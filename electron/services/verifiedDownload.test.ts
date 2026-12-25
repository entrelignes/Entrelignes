import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertSha256, installUv, sha256OfFile } from './verifiedDownload';

describe.runIf(process.platform !== 'win32')('verified downloads', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'verified-'));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  async function fakeUvArchive(): Promise<{ data: Buffer; sha256: string }> {
    const folder = path.join(dir, 'uv-aarch64-apple-darwin');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, 'uv'), '#!/bin/sh\necho uv-test\n');
    await fs.writeFile(path.join(folder, 'uvx'), '#!/bin/sh\necho uvx-test\n');
    const archive = path.join(dir, 'a.tar.gz');
    spawnSync('/usr/bin/tar', ['-czf', archive, '-C', dir, 'uv-aarch64-apple-darwin']);
    return { data: await fs.readFile(archive), sha256: await sha256OfFile(archive) };
  }

  it('installs uv when the checksum is right', async () => {
    const { data, sha256 } = await fakeUvArchive();
    const home = path.join(dir, 'home');
    let asked = '';
    const fetchImpl = (async (url: string) => {
      asked = url;
      return new Response(new Uint8Array(data));
    }) as unknown as typeof fetch;
    await installUv({ homeDir: home, fetchImpl, sha256 });
    expect(asked).toMatch(/^https:\/\/github\.com\/astral-sh\/uv\/releases\/download\/\d/);
    expect(spawnSync(path.join(home, '.local/bin/uv'), { encoding: 'utf8' }).stdout.trim()).toBe('uv-test');
    expect((await fs.readdir(path.join(home, '.local/bin'))).sort()).toEqual(['uv', 'uvx']);
  });

  it('installs nothing when the file was altered', async () => {
    const { data } = await fakeUvArchive();
    const home = path.join(dir, 'home');
    const fetchImpl = (async () => new Response(new Uint8Array(data))) as unknown as typeof fetch;
    await expect(installUv({ homeDir: home, fetchImpl, arch: 'arm64' })).rejects.toThrow('checksum');
    await expect(fs.access(path.join(home, '.local/bin/uv'))).rejects.toThrow();
  });

  it('deletes a file with a wrong checksum', async () => {
    const file = path.join(dir, 'x');
    await fs.writeFile(file, 'hello');
    await assertSha256(file, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824', 'x');
    await expect(assertSha256(file, '00', 'x')).rejects.toThrow('checksum');
    await expect(fs.access(file)).rejects.toThrow();
  });
});

describe('Lindera checksums', () => {
  it('knows the checksum of every file it downloads', async () => {
    const { LINDERA_UNIDIC_CWJ_URL, getLinderaBinaryDownloadUrl, linderaSha256 } = await import(
      './extraMorphemeEngines'
    );
    expect(linderaSha256(LINDERA_UNIDIC_CWJ_URL)).toMatch(/^[0-9a-f]{64}$/);
    const binary = getLinderaBinaryDownloadUrl();
    if (binary) expect(linderaSha256(binary)).toMatch(/^[0-9a-f]{64}$/);
    expect(() => linderaSha256('https://example.org/other.zip')).toThrow();
  });
});
