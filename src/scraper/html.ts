/**
 * DOM helpers with the exact semantics of legacy/scraper/scrapeutil.cpp,
 * which was written against Google's gumbo parser. Cheerio (parse5) builds the
 * same HTML5 tree, but gumbo has two quirks the scraping logic depends on:
 *
 *  - whitespace-only text nodes are a separate node type and are ignored by
 *    collectTexts()/getFirstText();
 *  - collectElements() does not descend into an element once it matched
 *    (unless `recursive`), and starts at the children of the given element.
 */
import * as cheerio from 'cheerio';
import type { AnyNode, Element, Text } from 'domhandler';

export type { Element };

const GUMBO_WHITESPACE = /^[ \t\n\f\r]*$/;

export function load(html: string) {
  return cheerio.load(html);
}

export function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

/** gumbo GUMBO_NODE_TEXT: a text node that is not whitespace-only */
function isText(node: AnyNode): node is Text {
  return node.type === 'text' && !GUMBO_WHITESPACE.test((node as Text).data);
}

export function root($: cheerio.CheerioAPI): Element {
  const html = $('html').get(0);
  if (!html) throw new Error('document has no <html> element');
  return html;
}

export function attr(elem: Element, name: string): string {
  return elem.attribs?.[name] ?? '';
}

export function parentElement(elem: Element): Element | null {
  for (let n = elem.parent; n; n = n.parent) {
    if (isElement(n)) return n;
  }
  return null;
}

export type ElementFilter = (elem: Element) => boolean;

export function byTag(tag: string): ElementFilter {
  return e => e.name === tag;
}

/** First element in document order (including `elem` itself) matching `filter`. */
export function getFirstElement(elem: Element, filter: ElementFilter): Element | null {
  if (filter(elem)) return elem;
  for (const child of elem.children) {
    if (!isElement(child)) continue;
    const found = getFirstElement(child, filter);
    if (found) return found;
  }
  return null;
}

/** Matching descendants of `elem`; does not look inside a matched element unless `recursive`. */
export function collectElements(elem: Element, filter: ElementFilter, recursive = false): Element[] {
  const out: Element[] = [];
  const visit = (node: AnyNode) => {
    if (!isElement(node)) return;
    const matches = filter(node);
    if (matches) out.push(node);
    if (!matches || recursive) node.children.forEach(visit);
  };
  elem.children.forEach(visit);
  return out;
}

/** All non-whitespace text nodes below `elem`, in document order, untrimmed. */
export function collectTexts(elem: Element): string[] {
  const out: string[] = [];
  const visit = (node: AnyNode) => {
    if (isText(node)) out.push(node.data);
    else if (isElement(node)) node.children.forEach(visit);
  };
  elem.children.forEach(visit);
  return out;
}

/** First non-whitespace text node below `elem` (depth first), or '' */
export function getFirstText(elem: Element): string {
  for (const child of elem.children) {
    if (isText(child)) return child.data;
    if (isElement(child)) {
      const t = getFirstText(child);
      if (t) return t;
    }
  }
  return '';
}

/**
 * Qt `QString::toInt(&ok)`: optional surrounding whitespace, optional sign,
 * decimal digits only. Returns null where Qt would report ok == false.
 */
export function qtToInt(s: string): number | null {
  const m = s.match(/^\s*([+-]?\d+)\s*$/);
  return m ? parseInt(m[1], 10) : null;
}

/** C++ `href.split("&id=").last().toInt()` — 0 if not a number. */
export function lastIdParam(href: string): number {
  const parts = href.split('&id=');
  return qtToInt(parts[parts.length - 1]) ?? 0;
}
