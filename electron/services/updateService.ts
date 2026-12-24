import type { AppUpdateInfo } from '../../src/shared/types';

export const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/benoitcollins/Entrelignes/releases/latest';
export const GITHUB_RELEASES_PAGE_URL =
  'https://github.com/benoitcollins/Entrelignes/releases/latest';

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(version: string): ParsedSemver {
  const withoutPrefix = version.trim().replace(/^v/i, '').split('+')[0];
  const dashIdx = withoutPrefix.indexOf('-');
  const core = dashIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, dashIdx);
  const preRaw = dashIdx === -1 ? '' : withoutPrefix.slice(dashIdx + 1);
  const parts = core.split('.').map((n) => Number.parseInt(n, 10));
  const prerelease = preRaw
    ? preRaw
        .split('.')
        .map((id) => id.trim())
        .filter(Boolean)
    : [];
  return {
    major: Number.isFinite(parts[0]) ? parts[0] : 0,
    minor: Number.isFinite(parts[1]) ? parts[1] : 0,
    patch: Number.isFinite(parts[2]) ? parts[2] : 0,
    prerelease,
  };
}

/**
 * SemVer 比較: a > b なら 1、a < b なら -1、同じなら 0
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

function safeGitHubReleaseUrl(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return GITHUB_RELEASES_PAGE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'github.com') {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  return GITHUB_RELEASES_PAGE_URL;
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
    const releaseUrl = safeGitHubReleaseUrl(data.html_url);
    if (!latestRaw || data.draft) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl,
      };
    }

    const latestVersion = latestRaw.replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

    return {
      hasUpdate,
      currentVersion,
      latestVersion,
      releaseUrl,
      publishedAt: data.published_at,
    };
  } finally {
    clearTimeout(timeout);
  }
}
