import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveSharePackageOptions } from '../shared/sharePackageOptions';

describe('SharePackageModal & picture viewer modal guards (#42)', () => {
  it('forces includeAudio to false when audioEstimate reports zero files', () => {
    expect(
      resolveSharePackageOptions({
        languages: ['en'],
        includeAudio: true,
        audioEstimate: { files: 0, bytes: 0 },
        includeNotes: true,
        includeBookmarks: true,
        bookmarkCount: 0,
      }),
    ).toEqual({
      languages: ['en'],
      includeAudio: false,
      includeNotes: true,
      includeBookmarks: false,
    });

    expect(
      resolveSharePackageOptions({
        languages: ['en', 'fr'],
        includeAudio: true,
        audioEstimate: { files: 12, bytes: 500_000 },
        includeNotes: false,
        includeBookmarks: true,
        bookmarkCount: 3,
      }),
    ).toEqual({
      languages: ['en', 'fr'],
      includeAudio: true,
      includeNotes: false,
      includeBookmarks: true,
    });
  });

  it('marks SharePackageModal with data-modal="true"', () => {
    const src = fs.readFileSync(
      path.join(__dirname, 'components/SharePackageModal.tsx'),
      'utf8',
    );
    expect(src).toContain('data-modal="true"');
  });

  it('marks the ScriptEditor picture viewer lightbox with data-modal="true"', () => {
    const src = fs.readFileSync(
      path.join(__dirname, 'components/ScriptEditor.tsx'),
      'utf8',
    );
    const idx = src.indexOf('{pictureViewer &&');
    expect(idx).toBeGreaterThan(-1);
    const snippet = src.slice(idx, idx + 400);
    expect(snippet).toContain('data-modal="true"');
  });
});
