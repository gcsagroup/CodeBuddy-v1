import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';

test('renderer CSS scans UI entry points without ingesting local conversations and fixtures', async () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const stylesheet = resolve(root, 'src/styles/main.css');
  const compiler = await compile(await readFile(stylesheet, 'utf8'), {
    base: dirname(stylesheet), onDependency() {},
  });
  // Use the same source resolution contract as the pinned Tailwind Vite plugin.
  const sources = (compiler.root === 'none' ? [] : compiler.root === null
    ? [{ base: root, pattern: '**/*', negated: false }]
    : [{ ...compiler.root, negated: false }]).concat(compiler.sources);
  const scanner = new Scanner({ sources });
  const candidates = scanner.scan();
  const files = new Set(scanner.files.map(file => resolve(file)));
  for (const entry of ['index.html', 'completion-popup.html', 'src/main.ts', 'src/completionPopupRenderer.tsx'])
    assert.ok(files.has(resolve(root, entry)), 'Missing UI entry: ' + entry);
  for (const file of files) {
    assert.ok(!file.split(/[\\/]/).includes('.local'), 'Local evidence must not contribute UI classes');
    assert.ok(!file.split(/[\\/]/).includes('out'), 'Packaged output must not contribute UI classes');
  }
  const css = compiler.build(candidates);
  assert.ok(/display:\s*flex/.test(css), 'UI utility classes must compile');
  assert.ok(css.includes('.composer-menu-surface'), 'Custom UI styles must remain');
});
