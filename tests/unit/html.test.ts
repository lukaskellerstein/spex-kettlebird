import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, html } from '../../src/views/html.ts';

test('escapes the five HTML special characters', () => {
  assert.equal(escapeHtml(`<a href="x">Tom & Jerry's</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
});

test('escapes values but not the template', () => {
  const name = '<script>alert(1)</script>';
  assert.equal(html`<b>${name}</b>`.__html, '<b>&lt;script&gt;alert(1)&lt;/script&gt;</b>');
});

test('does not escape nested html twice', () => {
  const inner = html`<i>${'a & b'}</i>`;
  assert.equal(html`<p>${inner}</p>`.__html, '<p><i>a &amp; b</i></p>');
});

test('joins lists, and skips null, undefined and false', () => {
  const items = ['x', '<y>'].map((item) => html`<li>${item}</li>`);
  assert.equal(html`<ul>${items}</ul>`.__html, '<ul><li>x</li><li>&lt;y&gt;</li></ul>');
  assert.equal(html`${null}${undefined}${false}|${0}`.__html, '|0');
});
