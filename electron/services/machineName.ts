import { execFileSync } from 'node:child_process';
import os from 'node:os';

export interface MachineNameProbe {
  platform?: NodeJS.Platform;
  hostname?: () => string;
  localHostName?: () => string | undefined;
}

let cachedMachineName: string | null = null;

export function sanitizeMachineName(hostname: string = os.hostname()): string {
  const sanitized = String(hostname ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '');
  return sanitized || 'unknown-machine';
}

export function resetMachineNameCache(): void {
  cachedMachineName = null;
}

function readLocalHostName(): string | undefined {
  try {
    const value = execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return value || undefined;
  } catch {
    return undefined;
  }
}

export function getMachineName(probe?: MachineNameProbe | string): string {
  if (typeof probe === 'string') return sanitizeMachineName(probe);
  if (!probe && cachedMachineName) return cachedMachineName;
  const platform = probe?.platform ?? process.platform;
  const hostname = (probe?.hostname ?? os.hostname)();
  let resolved = hostname;
  if (platform === 'darwin') {
    const local = probe?.localHostName ? probe.localHostName() : readLocalHostName();
    if (local) {
      resolved = local.endsWith('.local') ? local : `${local}.local`;
    }
  }
  const name = sanitizeMachineName(resolved);
  if (!probe) cachedMachineName = name;
  return name;
}
