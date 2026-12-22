import { afterEach, describe, expect, it } from 'vitest';
import {
  getMachineName,
  resetMachineNameCache,
  sanitizeMachineName,
} from './machineName';

afterEach(() => {
  resetMachineNameCache();
});

describe('machineName', () => {
  it('sanitizes host names into stable file names', () => {
    expect(sanitizeMachineName('Mac.lan')).toBe('Mac_lan');
    expect(sanitizeMachineName(' Benoit’s MacBook Pro ')).toBe('Benoit_s_MacBook_Pro');
    expect(sanitizeMachineName('---')).toBe('unknown-machine');
    expect(sanitizeMachineName('')).toBe('unknown-machine');
  });

  it('uses the macOS LocalHostName plus .local, then sanitizes it', () => {
    const name = getMachineName({
      platform: 'darwin',
      hostname: () => 'Mac.lan',
      localHostName: () => 'Benoits-MacBook-Pro-M4-2',
    });
    expect(name).toBe('Benoits-MacBook-Pro-M4-2_local');
  });

  it('falls back to os.hostname when LocalHostName is unavailable', () => {
    const name = getMachineName({
      platform: 'darwin',
      hostname: () => 'Mac.lan',
      localHostName: () => undefined,
    });
    expect(name).toBe('Mac_lan');
  });

  it('uses the hostname directly outside macOS', () => {
    expect(
      getMachineName({
        platform: 'linux',
        hostname: () => 'workstation.example',
        localHostName: () => 'ignored',
      }),
    ).toBe('workstation_example');
  });

  it('accepts a direct machine name probe', () => {
    expect(getMachineName('Test-Machine.local')).toBe('Test-Machine_local');
  });
});
