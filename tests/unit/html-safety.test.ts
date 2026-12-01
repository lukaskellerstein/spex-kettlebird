// Guards for the HTML rules (research R4, R15, 002 research B6, B11): build
// HTML only with `html` from hono/html, never raw() on data, no JSX, no inline
// script or style. The one browser script loads as a file, and builds no HTML.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** The one script tag that src/ may hold, and the one file that may hold it. */
const SCRIPT_TAG = '<script type="module" src="/static/basket.js"></script>';
const LAYOUT = path.join('src', 'web', 'pages', 'layout.ts');

function filesIn(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function count(text: string, word: string): number {
  return text.split(word).length - 1;
}

describe('HTML safety', () => {
  it('src/ has no raw HTML, no JSX, no inline style', () => {
    const forbidden = ['raw(', 'hono/jsx', 'hono/css', 'dangerouslySetInnerHTML', ' style='];
    const files = filesIn('src');
    assert.ok(files.length > 0);
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const word of forbidden) {
        assert.ok(!text.includes(word), `${path.relative(ROOT, file)} has "${word}"`);
      }
    }
  });

  it('src/ has <script only as the one module tag in layout.ts', () => {
    for (const file of filesIn('src')) {
      const text = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT, file);
      if (rel === LAYOUT) {
        assert.equal(count(text, '<script'), 1, `${rel} must hold exactly one <script`);
        assert.equal(count(text, SCRIPT_TAG), 1, `${rel} must hold exactly ${SCRIPT_TAG}`);
      } else {
        assert.ok(!text.includes('<script'), `${rel} has "<script"`);
      }
    }
  });

  it('public/ has no script tag and loads nothing from other sites', () => {
    const files = filesIn('public');
    assert.ok(files.length > 0);
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const word of ['<script', 'url(http', "fetch('http", 'fetch("http', 'fetch(`http']) {
        assert.ok(!text.includes(word), `${path.relative(ROOT, file)} has "${word}"`);
      }
    }
  });

  it('public/*.js runs no text as code and builds no HTML', () => {
    const scripts = filesIn('public').filter((file) => file.endsWith('.js'));
    assert.ok(scripts.length > 0);
    for (const file of scripts) {
      const text = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT, file);
      for (const word of [
        'eval(',
        'new Function',
        'insertAdjacentHTML',
        'outerHTML',
        'document.write',
      ]) {
        assert.ok(!text.includes(word), `${rel} has "${word}"`);
      }
      // The one allowed place: the server HTML of /basket/view into #basket-area.
      const allowed = rel === path.join('public', 'basket.js') ? 1 : 0;
      assert.equal(count(text, 'innerHTML'), allowed, `${rel}: innerHTML count`);
    }
  });
});
