import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

/**
 * Compress text into an open file without holding a second full copy of it.
 * Slices never end between the two halves of a surrogate pair, which would
 * otherwise be encoded as two replacement characters.
 */
export async function writeGzip(fd: number, text: string, slice = 1 << 20) {
  const gzip = createGzip();
  const written = pipeline(
    gzip,
    createWriteStream('', { fd, autoClose: false }),
  );
  // A failed destination must stop the loop below instead of waiting forever.
  let failed = false;
  const settled = written.catch(() => {
    failed = true;
  });
  for (let start = 0; start < text.length && !failed;) {
    let end = Math.min(text.length, start + slice);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end++;
    if (!gzip.write(text.slice(start, end)))
      await Promise.race([once(gzip, 'drain'), settled]);
    start = end;
  }
  if (!failed) gzip.end();
  await written;
}
