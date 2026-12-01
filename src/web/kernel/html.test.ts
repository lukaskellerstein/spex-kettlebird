import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { html, isSafeHtml, raw, toHtmlString } from './index.ts';

describe('html', () => {
  test('AC 13: escapes & < > " and \' in every interpolated value', () => {
    const name = '<script>alert(1)</script> & "Tea"';
    assert.equal(
      toHtmlString(html`<li>${name}</li>`),
      '<li>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Tea&quot;</li>',
    );
    assert.equal(toHtmlString(html`${"it's"}`), 'it&#39;s');
  });

  test('AC 13: a value right after = is quoted as an attribute value', () => {
    assert.equal(
      toHtmlString(html`<a href=${'/x" onclick="alert(1)'}>go</a>`),
      '<a href="/x&quot; onclick=&quot;alert(1)">go</a>',
    );
    assert.equal(toHtmlString(html`<input value= ${'a b'}>`), '<input value= "a b">');
    assert.equal(toHtmlString(html`<p id=${null}>`), '<p id="">');
    assert.equal(toHtmlString(html`<p data-n=${7} id=${'a'}>`), '<p data-n="7" id="a">');
  });

  test('AC 13: text outside a tag is escaped and never quoted, even after =', () => {
    assert.equal(toHtmlString(html`<p>Total = ${'5 < 6'}</p>`), '<p>Total = 5 &lt; 6</p>');
    assert.equal(toHtmlString(html`a=${'b'}`), 'a=b');
    assert.equal(toHtmlString(html`<a href=${'/x'}>${'<b>'}=${'c'}</a>`), '<a href="/x">&lt;b&gt;=c</a>');
    assert.equal(toHtmlString(html`1 < 2 = ${'yes'}`), '1 < 2 = yes');
  });

  test('AC 13: inside a quoted attribute value a value is escaped, not quoted again', () => {
    assert.equal(toHtmlString(html`<p title="${'x'}">`), '<p title="x">');
    assert.equal(toHtmlString(html`<a href="/p/${'a"b'}?q=${'1'}">`), '<a href="/p/a&quot;b?q=1">');
    assert.equal(toHtmlString(html`<p title='${"it's"}'>`), '<p title=\'it&#39;s\'>');
    assert.equal(toHtmlString(html`<p title="a = ${'b'}">`), '<p title="a = b">');
  });

  test('AC 13: a value anywhere else inside a tag is refused', () => {
    assert.throws(() => html`<a href=/p/${'slug'}>`, TypeError, 'middle of an unquoted value');
    assert.throws(() => html`<p ${'x onmouseover=alert(1)'}>`, TypeError, 'attribute-name position');
    assert.throws(() => html`<p class="a" ${'x'}>`, TypeError, 'after a quoted value');
    assert.throws(() => html`<${'script'}>`, TypeError, 'tag-name position');
    assert.throws(() => html`<p ${null}>`, TypeError, 'empty values too');
  });

  test('AC 13: SafeHtml and arrays are refused anywhere inside a tag', () => {
    assert.throws(() => html`<a href=${raw`/x`}>`, TypeError, 'after =');
    assert.throws(() => html`<a href="${raw`/x`}">`, TypeError, 'inside a quoted value');
    assert.throws(() => html`<a href=${['/x']}>`, TypeError, 'array after =');
    assert.throws(() => html`<a title="${['a', 'b']}">`, TypeError, 'array inside a quoted value');
    assert.throws(() => html`<p ${html`class="x"`}>`, TypeError, 'attribute-name position');
  });

  test('AC 13: SafeHtml that leaves a tag open puts the next value inside the tag', () => {
    const open = raw`<p `;
    assert.throws(() => html`${open}${'x'}>`, TypeError);
  });

  test('AC 13: SafeHtml and arrays of it pass through; null, undefined and false render empty', () => {
    const inner = html`<b>${'&'}</b>`;
    assert.equal(toHtmlString(html`<p>${inner}</p>`), '<p><b>&amp;</b></p>');
    assert.equal(toHtmlString(html`<ul>${['a', '<b>'].map((item) => html`<li>${item}</li>`)}</ul>`), '<ul><li>a</li><li>&lt;b&gt;</li></ul>');
    assert.equal(toHtmlString(html`[${null}${undefined}${false}]`), '[]');
    assert.equal(toHtmlString(html`${3} ${0}`), '3 0');
    assert.equal(toHtmlString(html`${['<', html`<i>`]}`), '&lt;<i>');
  });

  test('AC 13: only html and raw build SafeHtml', () => {
    assert.equal(isSafeHtml(html`x`), true);
    assert.equal(isSafeHtml(raw`<hr>`), true);
    assert.equal(isSafeHtml('<b>'), false);
    assert.equal(isSafeHtml({ html: '<b>' }), false);
    // A look-alike object is neither escaped text nor SafeHtml: it is refused.
    const forged = { toString: () => '<b>' } as unknown as string;
    assert.throws(() => html`${forged}`, TypeError);
  });

  test('AC 13: raw accepts literal markup only', () => {
    assert.equal(toHtmlString(raw`<hr>`), '<hr>');
    const tag = raw as unknown as (strings: TemplateStringsArray, ...values: unknown[]) => unknown;
    assert.throws(() => tag`<p>${'<script>'}</p>`, TypeError);
    assert.throws(() => (raw as unknown as (value: string) => unknown)('<script>'), TypeError);
  });
});
