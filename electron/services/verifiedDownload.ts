import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function sha256OfFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Refuses (and deletes) a downloaded file that is not exactly the one its publisher announced. */
export async function assertSha256(file: string, expected: string, label: string): Promise<void> {
  if ((await sha256OfFile(file)) === expected.toLowerCase()) return;
  await fsp.rm(file, { force: true });
  throw new Error(`${label}: the downloaded file is not the expected one (wrong checksum). Nothing was installed.`);
}

// Tested versions. Checksums: "digest" of the release files on GitHub.
export const UV_VERSION = '0.14.0';
const UV_ARCHIVES: Record<string, string | undefined> = {
  arm64: '9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1',
};
export const MLX_AUDIO_REQUIREMENT = 'mlx-audio[tts,server]==0.6.12';

const MAX_UV_ARCHIVE_BYTES = 100 * 1024 * 1024;

/** Puts the uv tool in <home>/.local/bin, from its official release, after checking it. */
export async function installUv(options: {
  homeDir: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  arch?: string;
  /** For tests only. */
  sha256?: string;
}): Promise<void> {
  const arch = options.arch ?? process.arch;
  const sha256 = options.sha256 ?? UV_ARCHIVES[arch];
  if (!sha256) throw new Error('The local voice needs a Mac with an Apple chip.');
  const folder = 'uv-aarch64-apple-darwin';
  const url = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${folder}.tar.gz`;
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'entrelignes-uv-'));
  try {
    const res = await (options.fetchImpl ?? fetch)(url, { signal: options.signal });
    if (!res.ok) throw new Error(`Could not download uv (HTTP ${res.status}).`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.byteLength > MAX_UV_ARCHIVE_BYTES) throw new Error('uv: the download is too large.');
    const archive = path.join(work, 'uv.tar.gz');
    await fsp.writeFile(archive, data);
    await assertSha256(archive, sha256, 'uv');
    await new Promise<void>((resolve, reject) => {
      const child = spawn('/usr/bin/tar', ['-xzf', archive, '-C', work], { stdio: 'ignore' });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar failed (${code}).`))));
    });
    options.signal?.throwIfAborted();
    const bin = path.join(options.homeDir, '.local', 'bin');
    await fsp.mkdir(bin, { recursive: true });
    for (const name of ['uvx', 'uv']) {
      const partial = path.join(bin, `.${name}.partial`);
      await fsp.copyFile(path.join(work, folder, name), partial);
      await fsp.chmod(partial, 0o755);
      await fsp.rename(partial, path.join(bin, name));
    }
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
