import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Settings voice panel (#46)', () => {
  it('does not render a speedScale slider in Settings (player speed menu is the only speed control)', () => {
    const source = fs.readFileSync(
      path.join(__dirname, 'components/Sidebar.tsx'),
      'utf8',
    );
    expect(source).not.toContain('voiceSettings.speedScale');
    expect(source).not.toContain("t('voice.speed')");
  });
});
