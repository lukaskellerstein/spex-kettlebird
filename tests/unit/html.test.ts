import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html, toHtmlString } from '../../src/html.ts';

test('a value with markup is escaped', () => {
  const text = '<script>alert(1)</script>';
  assert.equal(toHtmlString(html`<p>${text}</p>`), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
});

test('quotes and ampersands are escaped, so an attribute stays closed', () => {
  const alt = `Tom's "best" tea & more`;
  assert.equal(
    toHtmlString(html`<img alt="${alt}">`),
    '<img alt="Tom&#39;s &quot;best&quot; tea &amp; more">',
  );
});

test('nested html is not escaped twice', () => {
  const inner = html`<b>${'a & b'}</b>`;
  assert.equal(toHtmlString(html`<p>${inner}</p>`), '<p><b>a &amp; b</b></p>');
});

test('arrays are joined, and each item follows the same rule', () => {
  const items = ['<x>', html`<li>ok</li>`, 3];
  assert.equal(toHtmlString(html`<ul>${items}</ul>`), '<ul>&lt;x&gt;<li>ok</li>3</ul>');
});

test('null, undefined and false render as nothing', () => {
  assert.equal(toHtmlString(html`[${null}${undefined}${false}]`), '[]');
});

test('a plain object cannot pass as safe html', () => {
  const fake = { value: '<script>' } as unknown as string;
  assert.equal(toHtmlString(html`${fake}`), '[object Object]');
});
