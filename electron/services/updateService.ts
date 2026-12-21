import type { AppUpdateInfo } from '../../src/shared/types';

export const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/benoitcollins/Entrelignes/releases/latest';
export const GITHUB_RELEASES_PAGE_URL =
  'https://github.com/benoitcollins/Entrelignes/releases/latest';

function parseSemver(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

/**
 * SemVer 比較: a > b なら 1、a < b なら -1、同じなら 0
 */
export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
}

export async function checkForAppUpdate(currentVersion: string): Promise<AppUpdateInfo> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GITHUB_RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Entrelignes/${currentVersion} (+https://github.com/benoitcollins/Entrelignes)`,
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: GITHUB_RELEASES_PAGE_URL,
      };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as GitHubReleaseResponse;
    const latestRaw = (data.tag_name ?? '').trim();
    if (!latestRaw || data.draft) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
      };
    }

    const latestVersion = latestRaw.replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

    return {
      hasUpdate,
      currentVersion,
      latestVersion,
      releaseUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
      publishedAt: data.published_at,
    };
  } finally {
    clearTimeout(timeout);
  }
}
