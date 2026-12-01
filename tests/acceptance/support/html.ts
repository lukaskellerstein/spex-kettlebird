// A small reader for the HTML the store sends. Script tests use HTTP only, never a
// browser (.claude/rules/browser-tests.md), so they read the element tree, the
// attributes and the text themselves, with the HTML entities decoded.

export interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
  parent: HtmlElement | null;
}

export type HtmlNode = HtmlElement | string;

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

const RAW_TEXT_TAGS = new Set(["script", "style"]);

// A start tag of one of these closes an open <p>, as in HTML.
const CLOSES_OPEN_P = new Set([
  "address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6",
  "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘",
  rsquo: "’", ldquo: "“", rdquo: "”", shy: "­",
};

const START_TAG =
  /<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/y;
const END_TAG = /<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/y;
const ATTRIBUTE = /\s+([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#([0-9]+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g,
    (whole, decimal?: string, hex?: string, name?: string) => {
      if (decimal !== undefined || hex !== undefined) {
        const code = decimal !== undefined ? Number(decimal) : parseInt(hex!, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return Object.hasOwn(NAMED_ENTITIES, name!) ? NAMED_ENTITIES[name!] : whole;
    },
  );
}

function readAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase();
    if (Object.hasOwn(attrs, name)) continue; // the first one counts, as in HTML
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/** Reads an HTML text into a tree. The root is a "#document" element. */
export function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { tag: "#document", attrs: {}, children: [], parent: null };
  let current = root;
  let at = 0;
  const addText = (raw: string) => {
    if (raw !== "") current.children.push(decodeEntities(raw));
  };

  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt === -1) {
      addText(html.slice(at));
      break;
    }
    addText(html.slice(at, lt));
    at = lt;

    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      at = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", at) || html.startsWith("<?", at)) {
      const end = html.indexOf(">", at);
      at = end === -1 ? html.length : end + 1;
      continue;
    }

    END_TAG.lastIndex = at;
    const endTag = END_TAG.exec(html);
    if (endTag) {
      const tag = endTag[1].toLowerCase();
      let open: HtmlElement | null = current;
      while (open && open !== root && open.tag !== tag) open = open.parent;
      if (open && open !== root) current = open.parent!;
      at = END_TAG.lastIndex;
      continue;
    }

    START_TAG.lastIndex = at;
    const startTag = START_TAG.exec(html);
    if (startTag) {
      const tag = startTag[1].toLowerCase();
      if (current.tag === "p" && CLOSES_OPEN_P.has(tag)) current = current.parent!;
      const element: HtmlElement = {
        tag,
        attrs: readAttributes(startTag[2]),
        children: [],
        parent: current,
      };
      current.children.push(element);
      at = START_TAG.lastIndex;
      if (RAW_TEXT_TAGS.has(tag)) {
        const close = new RegExp(`</${tag}`, "ig");
        close.lastIndex = at;
        const found = close.exec(html);
        const stop = found ? found.index : html.length;
        element.children.push(html.slice(at, stop));
        at = stop;
      } else if (!VOID_TAGS.has(tag) && startTag[3] !== "/") {
        current = element;
      }
      continue;
    }

    addText("<"); // a "<" that starts no tag is text
    at += 1;
  }
  return root;
}

/** Every element under `root`, in the order of the HTML. */
export function elementsIn(root: HtmlElement): HtmlElement[] {
  const found: HtmlElement[] = [];
  const walk = (element: HtmlElement) => {
    for (const child of element.children) {
      if (typeof child === "string") continue;
      found.push(child);
      walk(child);
    }
  };
  walk(root);
  return found;
}

export function hasAttr(element: HtmlElement, name: string): boolean {
  return Object.hasOwn(element.attrs, name);
}

/** The elements under `root` with this tag (and this attribute, when given), in order. */
export function findAll(root: HtmlElement, tag: string, attr?: string): HtmlElement[] {
  return elementsIn(root).filter(
    (element) => element.tag === tag && (attr === undefined || hasAttr(element, attr)),
  );
}

/** The nearest element above `element` with this tag and this attribute. */
export function closest(element: HtmlElement, tag: string, attr: string): HtmlElement | null {
  let above = element.parent;
  while (above && !(above.tag === tag && hasAttr(above, attr))) above = above.parent;
  return above;
}

/** The text of an element, entities decoded; `skip` leaves out whole elements. */
export function textOf(
  element: HtmlElement,
  skip: (element: HtmlElement) => boolean = () => false,
): string {
  let text = "";
  for (const child of element.children) {
    if (typeof child === "string") text += child;
    else if (!skip(child)) text += textOf(child, skip);
  }
  return text;
}
