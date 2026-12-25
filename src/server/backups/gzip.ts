import { once } from 'node:events';
import { write as writeFd } from 'node:fs';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

function createFdWritable(fd: number) {
  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      let offset = 0;
      const step = () => {
        writeFd(
          fd,
          chunk,
          offset,
          chunk.byteLength - offset,
          null,
          (error, written) => {
            if (error) {
              callback(error);
              return;
            }
            offset += written;
            if (offset < chunk.byteLength) step();
            else callback();
          },
        );
      };
      step();
    },
  });
}

/**
 * Streams UTF-8 chunks produced by an async callback directly through gzip into
 * an open file descriptor with backpressure and error propagation. The caller
 * retains ownership of fd and is always responsible for closing it.
 */
export async function streamGzip<T>(
  fd: number,
  producer: (write: (chunk: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const gzip = createGzip();
  const written = pipeline(gzip, createFdWritable(fd));
  // A failed destination must stop the producer instead of waiting forever on drain.
  let failed = false;
  const settled = written.catch(() => {
    failed = true;
  });
  const write = async (chunk: string): Promise<void> => {
    if (failed) {
      await written;
      return;
    }
    if (!gzip.write(chunk)) await Promise.race([once(gzip, 'drain'), settled]);
    if (failed) await written;
  };
  let result: T;
  try {
    result = await producer(write);
  } catch (error) {
    gzip.destroy(error instanceof Error ? error : new Error(String(error)));
    await settled;
    throw error;
  }
  if (!failed) gzip.end();
  await written;
  return result;
}

/**
 * Compress text into an open file without holding a second full copy of it.
 * Slices never end between the two halves of a surrogate pair, which would
 * otherwise be encoded as two replacement characters.
 */
export async function writeGzip(fd: number, text: string, slice = 1 << 20) {
  await streamGzip(fd, async (write) => {
    for (let start = 0; start < text.length;) {
      let end = Math.min(text.length, start + slice);
      const last = text.charCodeAt(end - 1);
      if (end < text.length && last >= 0xd800 && last <= 0xdbff) end++;
      await write(text.slice(start, end));
      start = end;
    }
  });
}
