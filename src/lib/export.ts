// Exports: standalone HTML (single self-contained file) and paginated PDF (via print).
import readerCss from '../styles/reader.css?inline';

const MM = 96 / 25.4; // CSS px per millimetre
export const PAGE_SIZES = { A4: { w: 210, h: 297 }, Letter: { w: 215.9, h: 279.4 } } as const;
export type PageSize = keyof typeof PAGE_SIZES;

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Clean a clone of the rendered article for export: no UI, no change marks. */
export function cleanClone(article: HTMLElement): HTMLElement {
  const c = article.cloneNode(true) as HTMLElement;
  c.querySelectorAll('[data-noanchor], .rl-removed-marker').forEach(n => n.remove());
  c.querySelectorAll('.rl-change, .rl-flash, .rl-nav-target').forEach(n => n.classList.remove('rl-change', 'rl-flash', 'rl-nav-target'));
  c.querySelectorAll('[data-chg]').forEach(n => n.removeAttribute('data-chg'));
  return c;
}

/**
 * A single offline .html file: styles inlined, code already highlighted (inline
 * colours), diagrams as inline SVG, images as data URLs, math as native MathML.
 */
export function buildStandaloneHtml(article: HTMLElement, title: string, theme: string, vars: Record<string, string>): string {
  const c = cleanClone(article);
  // Native MathML needs no fonts: drop KaTeX's HTML layer and keep MathML visible.
  c.querySelectorAll('.katex-html').forEach(n => n.remove());
  c.querySelectorAll('.katex-mathml').forEach(n => n.classList.remove('katex-mathml'));
  const style = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  return `<!doctype html>
<html lang="en" data-theme="${escapeHtml(theme)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
<meta name="generator" content="Redline">
<title>${escapeHtml(title)}</title>
<style>
${readerCss}
body { margin: 0; background: var(--rl-bg); }
.rl-doc .katex-display { text-align: center; overflow: visible; }
math { font-size: 1.1em; }
math[display="block"] { display: block math; margin: 0.6em auto; overflow-x: auto; }
</style>
</head>
<body>
<main class="rl-doc" style="${escapeHtml(style)}">
${c.innerHTML}
</main>
</body>
</html>
`;
}

/**
 * Lay the document out into fixed-size pages so the PDF has real page sizes,
 * page numbers and no code blocks / images / diagrams split across pages
 * where avoidable. Returns the print container (caller removes it).
 */
export function paginate(article: HTMLElement, size: PageSize, pageNumbers: boolean, fontSize: number): HTMLElement {
  const { w, h } = PAGE_SIZES[size];
  const margin = 18, bottom = pageNumbers ? 22 : 18;
  const contentW = (w - margin * 2) * MM, contentH = (h - margin - bottom) * MM;

  const host = document.createElement('div');
  host.id = 'rl-print-host';
  const print = document.createElement('div');
  print.id = 'rl-print';
  print.setAttribute('data-theme', 'light');
  host.appendChild(print);
  document.getElementById('root')!.appendChild(host);

  // Measure each top-level block at page width.
  const measure = document.createElement('div');
  measure.className = 'rl-doc';
  measure.setAttribute('data-theme', 'light');
  Object.assign(measure.style, { position: 'absolute', left: '-99999px', top: '0', width: `${contentW}px`, maxWidth: 'none', padding: '0', fontSize: `${fontSize}px`, visibility: 'hidden' });
  document.body.appendChild(measure);
  const clean = cleanClone(article);
  const blocks = Array.from(clean.children) as HTMLElement[];
  const heights = blocks.map(b => {
    measure.appendChild(b);
    const hgt = b.getBoundingClientRect().height + parseFloat(getComputedStyle(b.firstElementChild ?? b).marginBottom || '0');
    return hgt;
  });
  measure.remove();

  const pages: HTMLElement[][] = [[]];
  let used = 0;
  blocks.forEach((b, i) => {
    const hgt = heights[i];
    const isHeading = /^H[1-6]$/.test(b.firstElementChild?.tagName ?? '');
    // keep headings with what follows
    const need = isHeading && i + 1 < blocks.length ? hgt + Math.min(heights[i + 1], 80) : hgt;
    if (used > 0 && used + need > contentH) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(b);
    used += hgt;
  });

  pages.forEach((list, i) => {
    const page = document.createElement('section');
    page.className = 'rl-page';
    Object.assign(page.style, { width: `${w}mm`, height: `${h}mm`, padding: `${margin}mm ${margin}mm ${bottom}mm` });
    const doc = document.createElement('div');
    doc.className = 'rl-doc';
    doc.style.fontSize = `${fontSize}px`;
    list.forEach(b => doc.appendChild(b));
    page.appendChild(doc);
    if (pageNumbers) {
      const no = document.createElement('div');
      no.className = 'rl-page-no';
      no.textContent = `${i + 1} / ${pages.length}`;
      page.appendChild(no);
    }
    print.appendChild(page);
  });

  const style = document.createElement('style');
  style.textContent = `@media print { @page { size: ${size === 'A4' ? 'A4' : 'letter'}; margin: 0; } }`;
  host.appendChild(style);
  return host;
}
