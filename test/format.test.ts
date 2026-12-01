import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { escapeHtml, html, SafeHtml } from '../src/html.ts';
import { formatPrice, priceFormatter } from '../src/money.ts';
import { resolveStatic } from '../src/static.ts';

describe('formatPrice, the store format: Czech koruna', () => {
  test('shows a whole price with no decimals', () => {
    assert.match(formatPrice(18900), /^189\s+Kč$/);
    assert.match(formatPrice(0), /^0\s+Kč$/);
  });

  test('shows haléř when there are any, with a decimal comma', () => {
    assert.match(formatPrice(18950), /^189,50\s+Kč$/);
  });

  test('groups thousands', () => {
    assert.match(formatPrice(119000), /^1\s190\s+Kč$/);
  });

  test('refuses a price that is not whole hundredths', () => {
    assert.throws(() => formatPrice(18900.5), /whole hundredths/);
  });
});

test('priceFormatter follows another currency and language', () => {
  const eur = priceFormatter('EUR', 'en');
  assert.equal(eur(850), '€8.50');
  assert.equal(eur(1200), '€12');
  assert.equal(eur(123456), '€1,234.56');
});

describe('html', () => {
  test('escapes every value', () => {
    const name = `<script>alert("x")</script> & 'y'`;
    assert.equal(
      html`<p title="${name}">${name}</p>`.value,
      '<p title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;">' +
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;</p>',
    );
  });

  test('keeps SafeHtml, joins lists, and drops null, undefined and false', () => {
    const items = ['a', '<b>'].map((x) => html`<li>${x}</li>`);
    assert.equal(
      html`<ul>${items}</ul>${null}${undefined}${false}${0}`.value,
      '<ul><li>a</li><li>&lt;b&gt;</li></ul>0',
    );
    assert.equal(html`${new SafeHtml('<br>')}`.value, '<br>');
  });

  test('escapeHtml leaves plain text alone', () => {
    assert.equal(escapeHtml('Oolong tea'), 'Oolong tea');
  });
});

describe('resolveStatic', () => {
  const root = '/srv/kettlebird/public';

  test('finds files of a known type in the folder', () => {
    assert.equal(resolveStatic(root, '/styles.css'), `${root}/styles.css`);
    assert.equal(resolveStatic(root, '/photos/sencha.svg'), `${root}/photos/sencha.svg`);
    assert.equal(resolveStatic(root, '/photos/green%20tea.svg'), `${root}/photos/green tea.svg`);
  });

  test('never leaves the folder', () => {
    for (const urlPath of [
      '/../package.json',
      '/../../etc/passwd.css',
      '/%2e%2e/src/server.css',
      '/photos/..%2f..%2fsecret.css',
      '/photos\\..\\x.css',
      '/x.css%00.svg',
    ]) {
      const file = resolveStatic(root, urlPath);
      assert.ok(file === null || file.startsWith(`${root}/`), `${urlPath} → ${file}`);
    }
  });

  test('refuses unknown types, folders and bad escapes', () => {
    assert.equal(resolveStatic(root, '/server.ts'), null);
    assert.equal(resolveStatic(root, '/'), null);
    assert.equal(resolveStatic(root, '/photos/%E0%A4%A.svg'), null);
  });
});
