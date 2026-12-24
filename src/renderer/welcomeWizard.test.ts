import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('WelcomeWizard received-book card', () => {
  it('selects the received option without immediately closing the wizard', () => {
    const source = fs.readFileSync(
      path.join(__dirname, 'components/WelcomeWizard.tsx'),
      'utf8',
    );
    const titleIdx = source.indexOf("t('welcome.startReceivedTitle')");
    expect(titleIdx).toBeGreaterThan(-1);
    const buttonStart = source.lastIndexOf('<button', titleIdx);
    expect(buttonStart).toBeGreaterThan(-1);
    const buttonMarkup = source.slice(buttonStart, titleIdx);
    expect(buttonMarkup).toContain("setStartChoice('received')");
    expect(buttonMarkup).not.toContain('onClose(');
  });
});
