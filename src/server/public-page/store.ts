import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Copy {
  day: string;
  build: string;
  built_at: string;
  etag: string;
  html: Uint8Array;
  gzip: Uint8Array;
  br: Uint8Array;
}

export interface Setting {
  enabled: boolean;
  token: string | null;
}

const OFF: Setting = { enabled: false, token: null };

async function readOptional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function createPublicStore(directory: string) {
  const file = (name: string) => join(directory, name);

  async function writeAtomic(name: string, data: string | Uint8Array) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const target = file(name);
    const temp = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temp, data, { mode: 0o600 });
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async function readSetting(): Promise<Setting> {
    try {
      const raw = await readOptional(file('setting.json'));
      if (!raw) return { ...OFF };
      const value = JSON.parse(raw.toString('utf8')) as Partial<Setting>;
      if (
        typeof value.enabled !== 'boolean' ||
        (value.token !== null && typeof value.token !== 'string')
      ) {
        return { ...OFF };
      }
      return { enabled: value.enabled, token: value.token };
    } catch {
      return { ...OFF };
    }
  }

  async function writeSetting(setting: Setting) {
    await writeAtomic(
      'setting.json',
      JSON.stringify({ enabled: setting.enabled, token: setting.token }),
    );
  }

  async function readCopy(): Promise<Copy | null> {
    try {
      const [meta, html, gzip, br] = await Promise.all([
        readOptional(file('copy.json')),
        readOptional(file('copy.html')),
        readOptional(file('copy.html.gz')),
        readOptional(file('copy.html.br')),
      ]);
      if (!meta || !html || !gzip || !br) return null;
      const value = JSON.parse(meta.toString('utf8')) as Record<
        string,
        unknown
      >;
      const { day, build, built_at, etag } = value;
      if (
        typeof day !== 'string' ||
        typeof build !== 'string' ||
        typeof built_at !== 'string' ||
        typeof etag !== 'string'
      ) {
        return null;
      }
      const digest = createHash('sha256').update(html).digest('hex');
      if (etag !== `"${digest.slice(0, 32)}"`) return null;
      return {
        day,
        build,
        built_at,
        etag,
        html: new Uint8Array(html),
        gzip: new Uint8Array(gzip),
        br: new Uint8Array(br),
      };
    } catch {
      return null;
    }
  }

  async function writeCopy(copy: Copy) {
    await writeAtomic('copy.html', copy.html);
    await writeAtomic('copy.html.gz', copy.gzip);
    await writeAtomic('copy.html.br', copy.br);
    await writeAtomic(
      'copy.json',
      JSON.stringify({
        day: copy.day,
        build: copy.build,
        built_at: copy.built_at,
        etag: copy.etag,
      }),
    );
  }

  async function clearCopy() {
    await rm(file('copy.json'), { force: true });
    await Promise.all(
      ['copy.html', 'copy.html.gz', 'copy.html.br'].map((name) =>
        rm(file(name), { force: true }),
      ),
    );
  }

  return { readSetting, writeSetting, readCopy, writeCopy, clearCopy };
}
