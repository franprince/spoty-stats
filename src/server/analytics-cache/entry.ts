const RAW = 0;
const GZIP = 1;

export interface Entry {
  /** Uncompressed JSON; absent when only the gzip representation was stored. */
  bytes?: Uint8Array;
  gzip?: Uint8Array;
  /** Uncompressed length. */
  size: number;
}

/** Stored results keep the gzip body so restarts never recompress cached views. */
export function encodeEntry(bytes: Uint8Array, gzip?: Uint8Array) {
  const body = gzip ?? bytes;
  const entry = new Uint8Array(5 + body.byteLength);
  const view = new DataView(entry.buffer);
  view.setUint8(0, gzip ? GZIP : RAW);
  view.setUint32(1, bytes.byteLength);
  entry.set(body, 5);
  return entry;
}

export function decodeEntry(entry: Uint8Array): Entry | null {
  if (entry.byteLength < 5) return null;
  const view = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
  const size = view.getUint32(1);
  const body = entry.subarray(5);
  switch (view.getUint8(0)) {
    case RAW:
      return body.byteLength === size ? { bytes: body, size } : null;
    case GZIP:
      return { gzip: body, size };
    default:
      return null;
  }
}
