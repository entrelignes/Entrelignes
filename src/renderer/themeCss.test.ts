import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every pale text shade used in the interface must be redefined for the light themes. */
describe('light themes', () => {
  const css = fs.readFileSync(path.join(__dirname, 'index.css'), 'utf8');
  const light = css.slice(css.indexOf("html[data-theme='paper'] {"));
  const dirs = [__dirname, path.join(__dirname, 'components')];
  const used = new Set<string>();
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.tsx'))) {
      const source = fs.readFileSync(path.join(dir, name), 'utf8');
      for (const m of source.matchAll(/\btext-([a-z]+)-(50|100|200|300)\b/g)) used.add(`${m[1]}-${m[2]}`);
    }
  }

  it('redefines each pale text colour that components use', () => {
    const missing = [...used].filter((shade) => !light.includes(`--color-${shade}:`));
    expect(missing).toEqual([]);
  });
});
