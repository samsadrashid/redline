// DOM utilities for the rendered document: text indexing, highlights,
// Mermaid rendering and rich copy.

export interface TextIndex {
  text: string;
  nodes: { node: Text; start: number }[];
}

const BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, summary, .rl-block';
const SKIP_SELECTOR = '[data-noanchor], .rl-removed-marker, svg, .katex-mathml, style, script';

/** Concatenated text of a container (skipping UI chrome), with node offsets. */
export function buildTextIndex(root: HTMLElement): TextIndex {
  const nodes: TextIndex['nodes'] = [];
  let text = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest(SKIP_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let lastBlock: Element | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    // Separate block-level elements with a newline so words never run together
    // across blocks (e.g. a heading and the paragraph after it).
    const block = n.parentElement?.closest(BLOCK_SELECTOR) ?? null;
    if (lastBlock && block !== lastBlock && text && !text.endsWith('\n')) text += '\n';
    lastBlock = block;
    nodes.push({ node: n, start: text.length });
    text += n.data;
  }
  return { text, nodes };
}

function locate(idx: TextIndex, offset: number, preferNext = false): { node: Text; offset: number } | null {
  let lo = 0, hi = idx.nodes.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (idx.nodes[mid].start <= offset) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (best < 0) return null;
  let e = idx.nodes[best];
  if (preferNext && offset - e.start === e.node.data.length && idx.nodes[best + 1]) e = idx.nodes[best + 1];
  return { node: e.node, offset: Math.min(offset - e.start, e.node.data.length) };
}

export function rangeFor(idx: TextIndex, start: number, end: number): Range | null {
  const a = locate(idx, start, true), b = locate(idx, end);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return r;
}

/** Map a DOM selection range to text offsets within the index. */
export function offsetsOf(idx: TextIndex, range: Range): [number, number] | null {
  const pos = (node: Node, off: number): number | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      const e = idx.nodes.find(x => x.node === node);
      if (e) return e.start + off;
    }
    // Element boundary: find first indexed text node at/after the boundary point.
    const probe = document.createRange();
    probe.setStart(node, off);
    for (const e of idx.nodes) {
      if (probe.comparePoint(e.node, 0) >= 0) return e.start;
    }
    return idx.text.length;
  };
  const s = pos(range.startContainer, range.startOffset), e = pos(range.endContainer, range.endOffset);
  return s === null || e === null || e <= s ? null : [s, e];
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
const registry = (): HighlightRegistry | null => (globalThis.CSS as unknown as { highlights?: HighlightRegistry })?.highlights ?? null;

export function setHighlight(name: string, ranges: Range[]) {
  const reg = registry();
  const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!reg || !H) return;
  if (!ranges.length) reg.delete(name);
  else reg.set(name, new H(...ranges));
}

export function findAll(idx: TextIndex, query: string): [number, number][] {
  if (!query) return [];
  const hay = idx.text.toLocaleLowerCase(), q = query.toLocaleLowerCase();
  const out: [number, number][] = [];
  for (let i = hay.indexOf(q); i !== -1 && out.length < 5000; i = hay.indexOf(q, i + q.length)) out.push([i, i + q.length]);
  return out;
}

export function scrollRangeIntoView(range: Range, scroller: HTMLElement) {
  const r = range.getBoundingClientRect(), s = scroller.getBoundingClientRect();
  if (r.top < s.top + 60 || r.bottom > s.bottom - 60) scroller.scrollTo({ top: scroller.scrollTop + r.top - s.top - s.height / 3, behavior: 'smooth' });
}

/** Nearest heading text at or before a node, in document order. */
export function headingBefore(root: HTMLElement, node: Node): string {
  const hs = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  let found = '';
  for (const h of hs) {
    if (h === node || h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING || h.contains(node)) found = h.textContent ?? '';
    else break;
  }
  return found.trim();
}

// ---------------- Mermaid ----------------
let mermaidMod: Promise<typeof import('mermaid')['default']> | null = null;
const svgCache = new Map<string, string>();
let seq = 0;

export async function renderMermaid(root: HTMLElement, dark: boolean) {
  const els = Array.from(root.querySelectorAll<HTMLElement>('.rl-mermaid:not([data-done])'));
  if (!els.length) return;
  if (!mermaidMod) mermaidMod = import('mermaid').then(m => m.default);
  const mermaid = await mermaidMod;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral', fontFamily: 'inherit' });
  for (const el of els) {
    const src = el.dataset.source ?? '';
    const key = (dark ? 'd:' : 'l:') + src;
    el.dataset.done = '1';
    try {
      let svg = svgCache.get(key);
      if (!svg) {
        svg = (await mermaid.render(`rl-mmd-${++seq}`, src)).svg;
        svgCache.set(key, svg);
      }
      el.innerHTML = svg;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).split('\n').slice(0, 6).join('\n');
      el.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'rl-error';
      box.innerHTML = '<strong>Mermaid diagram failed to render</strong>';
      const pre = document.createElement('pre');
      pre.textContent = msg + '\n\n' + src;
      box.appendChild(pre);
      el.appendChild(box);
      document.querySelectorAll(`#drl-mmd-${seq}, #rl-mmd-${seq}`).forEach(n => n.remove());
    }
  }
}

// ---------------- Rich copy ----------------
const INLINE_PROPS = ['color', 'background-color', 'font-weight', 'font-style', 'font-family', 'font-size', 'text-decoration-line', 'border', 'padding', 'border-radius', 'text-align'];

/**
 * Produce HTML for a piece of the document with computed styles inlined, so it
 * pastes cleanly into Slack, Google Docs, Notion and mail. `scope` is a live
 * element containing everything `makeClone` copies.
 */
export function styledHtml(scope: Element, makeClone: () => Node): string {
  const live = [scope, ...Array.from(scope.querySelectorAll('*'))];
  live.forEach((el, i) => el.setAttribute('data-rlid', String(i)));
  const wrap = document.createElement('div');
  try {
    wrap.appendChild(makeClone());
  } finally {
    live.forEach(el => el.removeAttribute('data-rlid'));
  }
  wrap.querySelectorAll('[data-noanchor], .rl-removed-marker, .katex-html').forEach(n => n.remove());
  wrap.querySelectorAll('[data-rlid]').forEach(el => {
    const src = live[Number(el.getAttribute('data-rlid'))];
    el.removeAttribute('data-rlid');
    if (!src) return;
    const cs = getComputedStyle(src);
    const parts: string[] = [];
    for (const p of INLINE_PROPS) {
      const v = cs.getPropertyValue(p);
      if (!v || v === 'normal' || v === 'none' || v.startsWith('0px') || v === 'rgba(0, 0, 0, 0)' || v === 'start') continue;
      if (p === 'font-family' && !/^(CODE|PRE|SPAN)$/.test(el.tagName)) continue;
      parts.push(`${p}:${v}`);
    }
    if (parts.length) el.setAttribute('style', parts.join(';'));
    el.removeAttribute('class');
    el.removeAttribute('data-source');
  });
  return wrap.innerHTML;
}

export async function writeRichClipboard(html: string, text: string) {
  const doc = `<meta charset="utf-8"><div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5">${html}</div>`;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([doc], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}
