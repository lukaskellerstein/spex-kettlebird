import { esc, layout } from './html.ts';
import { t } from './texts.ts';

/**
 * The terms page or the privacy page: the text the owners wrote in the settings, as plain
 * text. A blank line starts a new paragraph. An empty text says that it is still missing.
 */
export function legalPage(title: string, text: string, missing: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== '');
  const content =
    paragraphs.length === 0
      ? `<p class="notice">${esc(missing)}</p>`
      : paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>\n')}</p>`).join('\n');
  return layout(title, `<h2>${esc(title)}</h2>
<div class="legal">
${content}
</div>
<p><a href="/">${esc(t.backToStore)}</a></p>`);
}
