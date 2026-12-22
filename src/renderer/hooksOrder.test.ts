import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * React crashes the whole window ("Rendered fewer hooks than expected") when a component returns
 * early and still has hooks below. Closing the welcome guide did exactly that. This checks every
 * component file for a component-level `return null` followed by a component-level hook.
 */
function hooksAfterEarlyReturn(source: string): string[] {
  const problems: string[] = [];
  let returnLine = 0;
  let inReturnBlock = false;
  source.split('\n').forEach((line, index) => {
    if (/^(export )?(default )?(const|function) [A-Z]/.test(line)) returnLine = 0;
    if (/^ {2}if \(.*\) return\b/.test(line)) returnLine = index + 1;
    if (/^ {2}if \(.*\{$/.test(line)) inReturnBlock = true;
    if (inReturnBlock && /^ {4}return\b/.test(line)) returnLine = index + 1;
    if (/^ {2}\}/.test(line)) inReturnBlock = false;
    if (returnLine && /^ {2}(const .*= )?(React\.)?use[A-Z]\w*(<.*>)?\(/.test(line)) {
      problems.push(`line ${index + 1} (hook) after line ${returnLine} (return): ${line.trim()}`);
    }
  });
  return problems;
}

describe('component hooks', () => {
  const dir = path.join(__dirname, 'components');
  const files = [
    path.join(__dirname, 'App.tsx'),
    ...fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => path.join(dir, name)),
  ];

  it('detects the mistake', () => {
    const bad = 'const A = () => {\n  if (!open) return null;\n  const x = useMemo(() => 1, []);\n};';
    expect(hooksAfterEarlyReturn(bad)).toHaveLength(1);
  });

  it.each(files.map((file) => [path.basename(file), file]))('%s has no hook after an early return', (_name, file) => {
    expect(hooksAfterEarlyReturn(fs.readFileSync(file, 'utf8'))).toEqual([]);
  });
});
