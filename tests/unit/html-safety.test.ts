// Guards for the HTML rules (research R4, R15): build HTML only with `html`
// from hono/html, never raw() on data, no JSX, no inline script or style.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '../..');

function filesIn(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

describe('HTML safety', () => {
  it('src/ has no raw HTML, no JSX, no inline script or style', () => {
    const forbidden = [
      'raw(',
      'hono/jsx',
      'hono/css',
      'dangerouslySetInnerHTML',
      '<script',
      ' style=',
    ];
    const files = filesIn('src');
    assert.ok(files.length > 0);
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const word of forbidden) {
        assert.ok(!text.includes(word), `${path.relative(ROOT, file)} has "${word}"`);
      }
    }
  });

  it('public/ has no script and loads nothing from other sites', () => {
    const files = filesIn('public');
    assert.ok(files.length > 0);
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const word of ['<script', 'url(http']) {
        assert.ok(!text.includes(word), `${path.relative(ROOT, file)} has "${word}"`);
      }
    }
  });
});
