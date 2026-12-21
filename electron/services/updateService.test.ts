import { describe, expect, it, vi } from 'vitest';
import {
  checkForAppUpdate,
  compareSemver,
  GITHUB_RELEASES_API_URL,
  GITHUB_RELEASES_PAGE_URL,
} from './updateService';

describe('updateService', () => {
  it('SemVerを正しく比較できる', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('v1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.0.0', 'v1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('0.9.5', '1.0.0')).toBe(-1);
  });

  it('points the update checker at benoitcollins/Entrelignes', () => {
    expect(GITHUB_RELEASES_API_URL).toBe(
      'https://api.github.com/repos/benoitcollins/Entrelignes/releases/latest',
    );
    expect(GITHUB_RELEASES_PAGE_URL).toBe(
      'https://github.com/benoitcollins/Entrelignes/releases/latest',
    );
  });

  it('treats a 404 as no update', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const info = await checkForAppUpdate('1.0.0');
      expect(info.hasUpdate).toBe(false);
      expect(info.currentVersion).toBe('1.0.0');
      expect(info.latestVersion).toBe('1.0.0');
      expect(info.releaseUrl).toBe(GITHUB_RELEASES_PAGE_URL);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
