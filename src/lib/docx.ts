// Word (.docx) export: walks the rendered article and rebuilds it as a Word document.
// Runs fully offline. Diagrams and SVG images are rasterised to PNG; math is written
// as its TeX source; code keeps its highlight colours.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat,
  Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
  type IParagraphOptions, type ParagraphChild,
} from 'docx';
import { cleanClone } from './export';

const RED = 'E72E2E';
const MUTED = '6B6A66';
const BORDER = 'D9D6D0';
const SUBTLE = 'F3F1EE';
const MONO = 'Menlo';
const MAX_IMG_W = 600; // px, fits a 6.5in text column at 96 dpi

type Img = { data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; w: number; h: number };
type Style = { bold?: boolean; italics?: boolean; strike?: boolean; code?: boolean; sup?: boolean; color?: string; link?: boolean; size?: number };
type Block = Paragraph | Table;
type Ctx = { quote: number; list?: { ordered: boolean; level: number; instance: number } };

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function dataUrlBytes(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = src; });
}

/** Draw any image source onto a canvas and return PNG bytes (used for SVG, WebP, diagrams). */
async function rasterise(src: string, w?: number, h?: number): Promise<Img> {
  const img = await loadImage(src);
  const width = Math.round(w || img.naturalWidth || 600), height = Math.round(h || img.naturalHeight || 400);
  const scale = 2;
  const c = document.createElement('canvas');
  c.width = width * scale; c.height = height * scale;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return { data: dataUrlBytes(c.toDataURL('image/png')), type: 'png', w: width, h: height };
}

async function imageFromSrc(src: string): Promise<Img | null> {
  if (!src.startsWith('data:')) return null; // remote / unresolved images are never fetched
  const mime = src.slice(5, src.indexOf(';')).toLowerCase();
  const direct: Record<string, Img['type']> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' };
  try {
    if (direct[mime]) {
      const img = await loadImage(src);
      return { data: dataUrlBytes(src), type: direct[mime], w: img.naturalWidth, h: img.naturalHeight };
    }
    return await rasterise(src);
  } catch { return null; }
}

/** Re-render a diagram in a light theme with plain SVG labels (no foreignObject), then rasterise. */
async function diagramImage(source: string): Promise<Img | null> {
  try {
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', fontFamily: 'Helvetica, Arial, sans-serif' });
    const { svg } = await mermaid.render(`rl-docx-${Math.random().toString(36).slice(2)}`, source);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    // HTML labels (foreignObject) cannot be drawn to a canvas: swap each for centred SVG text.
    doc.querySelectorAll('foreignObject').forEach(fo => {
      const w = parseFloat(fo.getAttribute('width') ?? '0'), h = parseFloat(fo.getAttribute('height') ?? '0');
      const x = parseFloat(fo.getAttribute('x') ?? '0'), y = parseFloat(fo.getAttribute('y') ?? '0');
      const lines = (fo.textContent ?? '').trim().split(/\n+/).map(s => s.trim()).filter(Boolean);
      const text = doc.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(x + w / 2));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-family', 'Helvetica, Arial, sans-serif');
      text.setAttribute('font-size', '14');
      text.setAttribute('fill', '#333333');
      const lh = 17, top = y + h / 2 - ((lines.length - 1) * lh) / 2 + 5;
      lines.forEach((l, i) => {
        const t = doc.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        t.setAttribute('x', String(x + w / 2));
        t.setAttribute('y', String(top + i * lh));
        t.textContent = l;
        text.appendChild(t);
      });
      fo.replaceWith(text);
    });
    const vb = (doc.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const w = vb.length === 4 && vb[2] > 0 ? vb[2] : 600, h = vb.length === 4 && vb[3] > 0 ? vb[3] : 400;
    doc.setAttribute('width', String(w)); doc.setAttribute('height', String(h));
    const url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(doc))));
    return await rasterise(url, w, h);
  } catch { return null; }
}

function fit(img: Img, max = MAX_IMG_W) {
  const w = img.w || max, h = img.h || max * 0.6;
  const k = Math.min(1, max / w);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

function imageRun(img: Img, max?: number) {
  return new ImageRun({ type: img.type, data: img.data, transformation: fit(img, max) });
}

function cssColor(el: Element): string | undefined {
  const c = (el as HTMLElement).style?.color;
  if (!c) return;
  if (c.startsWith('#')) return c.slice(1, 7).toUpperCase();
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? m.slice(1, 4).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase() : undefined;
}

export async function buildDocx(article: HTMLElement, title: string): Promise<Blob> {
  const root = cleanClone(article);

  // Resolve all images and diagrams up front (async), keyed by element.
  const images = new Map<Element, Img | null>();
  await Promise.all([
    ...Array.from(root.querySelectorAll('img')).map(async el => images.set(el, await imageFromSrc(el.getAttribute('src') ?? ''))),
    ...Array.from(root.querySelectorAll('.rl-mermaid')).map(async el => {
      const src = (el as HTMLElement).dataset.source ?? el.querySelector('pre')?.textContent ?? '';
      images.set(el, src ? await diagramImage(src) : null);
    }),
  ]);

  let listInstance = 0;

  const run = (text: string, s: Style) => new TextRun({
    text, bold: s.bold, italics: s.italics, strike: s.strike, superScript: s.sup,
    color: s.link ? RED : s.color, underline: s.link ? {} : undefined, size: s.size,
    font: s.code ? MONO : undefined,
    shading: s.code && !s.color ? { type: ShadingType.CLEAR, color: 'auto', fill: SUBTLE } : undefined,
  });

  function inlines(node: Node, s: Style): ParagraphChild[] {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent ?? '').replace(/\s+/g, ' ');
      return t ? [run(t, s)] : [];
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const el = node as HTMLElement, tag = el.tagName;
    if (el.classList.contains('katex')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? el.textContent ?? '';
      return [new TextRun({ text: tex, italics: true, font: 'Cambria Math' })];
    }
    const kids = () => Array.from(el.childNodes).flatMap(n => inlines(n, s));
    const withStyle = (x: Style) => Array.from(el.childNodes).flatMap(n => inlines(n, { ...s, ...x }));
    switch (tag) {
      case 'BR': return [new TextRun({ text: '', break: 1 })];
      case 'STRONG': case 'B': return withStyle({ bold: true });
      case 'EM': case 'I': return withStyle({ italics: true });
      case 'DEL': case 'S': return withStyle({ strike: true });
      case 'CODE': case 'KBD': return withStyle({ code: true });
      case 'SUP': return withStyle({ sup: true });
      case 'INPUT': return (el as HTMLInputElement).type === 'checkbox' ? [run((el as HTMLInputElement).checked ? '☑ ' : '☐ ', s)] : [];
      case 'IMG': {
        const img = images.get(el);
        return img ? [imageRun(img)] : [run(`[${el.getAttribute('alt') || 'image'}]`, { ...s, italics: true, color: MUTED })];
      }
      case 'A': {
        const href = el.getAttribute('href') ?? '';
        if (/^(https?:|mailto:)/i.test(href)) return [new ExternalHyperlink({ link: href, children: withStyle({ link: true }) as TextRun[] })];
        return withStyle({ link: !href.startsWith('#') || !s.sup ? true : undefined });
      }
      case 'BUTTON': return [];
      default: return kids();
    }
  }

  const para = (children: ParagraphChild[], o: Partial<IParagraphOptions> = {}, ctx?: Ctx) => new Paragraph({
    children,
    ...(ctx?.quote ? { indent: { left: 360 * ctx.quote }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: RED, space: 8 } } } : {}),
    ...o,
  });

  function codeBlock(pre: Element): Paragraph[] {
    // Leaf text nodes with their nearest inline colour; split into lines.
    const lines: TextRun[][] = [[]];
    const walk = (n: Node, color?: string) => {
      if (n.nodeType === Node.TEXT_NODE) {
        (n.textContent ?? '').split('\n').forEach((part, i) => {
          if (i > 0) lines.push([]);
          if (part) lines[lines.length - 1].push(new TextRun({ text: part, font: MONO, size: 18, color }));
        });
        return;
      }
      if (n.nodeType === Node.ELEMENT_NODE) n.childNodes.forEach(c => walk(c, cssColor(n as Element) ?? color));
    };
    walk(pre.querySelector('code') ?? pre);
    while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop();
    return lines.map((l, i) => new Paragraph({
      children: l.length ? l : [new TextRun({ text: '', font: MONO, size: 18 })],
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: SUBTLE },
      spacing: { before: 0, after: i === lines.length - 1 ? 200 : 0, line: 260 },
      keepLines: true, keepNext: i < lines.length - 1,
    }));
  }

  function table(el: HTMLTableElement): Table {
    const rows = Array.from(el.rows).map(tr => new TableRow({
      tableHeader: tr.parentElement?.tagName === 'THEAD',
      children: Array.from(tr.cells).map(td => {
        const head = td.tagName === 'TH';
        const align = td.getAttribute('align') ?? (td as HTMLElement).style.textAlign;
        return new TableCell({
          shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: SUBTLE } : undefined,
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [new Paragraph({
            children: Array.from(td.childNodes).flatMap(n => inlines(n, { bold: head })),
            alignment: align === 'center' ? AlignmentType.CENTER : align === 'right' ? AlignmentType.RIGHT : undefined,
          })],
        });
      }),
    }));
    const b = { style: BorderStyle.SINGLE, size: 4, color: BORDER };
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, borders: { top: b, bottom: b, left: b, right: b, insideHorizontal: b, insideVertical: b } });
  }

  function listItems(list: Element, ctx: Ctx): Block[] {
    const ordered = list.tagName === 'OL';
    const level = ctx.list ? ctx.list.level + 1 : 0;
    const instance = ++listInstance;
    const inner: Ctx = { quote: ctx.quote, list: { ordered, level, instance } };
    const out: Block[] = [];
    for (const li of Array.from(list.children)) {
      if (li.tagName !== 'LI') continue;
      const task = li.classList.contains('task-list-item');
      let lead: ParagraphChild[] = [];
      const rest: Block[] = [];
      for (const n of Array.from(li.childNodes)) {
        const e = n as Element;
        if (n.nodeType === Node.ELEMENT_NODE && (e.tagName === 'UL' || e.tagName === 'OL')) rest.push(...listItems(e, inner));
        else if (n.nodeType === Node.ELEMENT_NODE && e.tagName === 'P' && !lead.length && !rest.length) lead = inlines(e, {});
        else if (n.nodeType === Node.ELEMENT_NODE && /^(P|PRE|DIV|BLOCKQUOTE|TABLE)$/.test(e.tagName)) rest.push(...blocks(e, inner));
        else if (!rest.length) lead.push(...inlines(n, {}));
      }
      out.push(para(lead, task
        ? { indent: { left: 360 * (level + 1) + 360 * ctx.quote } }
        : { numbering: { reference: ordered ? 'rl-ol' : 'rl-ul', level: Math.min(level, 8), instance } }, task ? undefined : ctx));
      out.push(...rest);
    }
    return out;
  }

  function blocks(el: Element, ctx: Ctx): Block[] {
    const tag = el.tagName, cl = el.classList;
    if (cl.contains('rl-mermaid')) {
      const img = images.get(el);
      return img ? [para([imageRun(img)], { alignment: AlignmentType.CENTER, spacing: { after: 200 } })] : codeBlock(el.querySelector('pre') ?? el);
    }
    if (cl.contains('katex-display')) {
      return [para(inlines(el.querySelector('.katex') ?? el, {}), { alignment: AlignmentType.CENTER, spacing: { after: 200 } })];
    }
    if (cl.contains('rl-code')) return codeBlock(el.querySelector('pre') ?? el);
    if (cl.contains('rl-fm')) {
      const rows = Array.from(el.querySelectorAll('dt')).map(dt => {
        const dd = dt.nextElementSibling;
        const value = dd ? Array.from(dd.querySelectorAll('.rl-chip')).map(c => c.textContent?.trim()).filter(Boolean).join(', ') || (dd.textContent ?? '').trim() : '';
        return new TableRow({ children: [
          new TableCell({ width: { size: 25, type: WidthType.PERCENTAGE }, children: [new Paragraph({ children: [new TextRun({ text: dt.textContent ?? '', color: MUTED, size: 18 })] })] }),
          new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: value, size: 18 })] })] }),
        ] });
      });
      const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      return [
        para([new TextRun({ text: 'FRONT MATTER', color: MUTED, size: 16, characterSpacing: 20 })], { spacing: { after: 60 } }),
        new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none } }),
        para([], { spacing: { after: 200 } }),
      ];
    }
    if (/^H[1-6]$/.test(tag)) return [para(inlines(el, {}), { heading: HEADINGS[+tag[1] - 1], keepNext: true })];
    switch (tag) {
      case 'P': return [para(inlines(el, ctx.quote ? { color: MUTED } : {}), {}, ctx)];
      case 'UL': case 'OL': return listItems(el, ctx);
      case 'PRE': return codeBlock(el);
      case 'TABLE': return [table(el as HTMLTableElement), para([])];
      case 'BLOCKQUOTE': return Array.from(el.children).flatMap(c => blocks(c, { ...ctx, quote: ctx.quote + 1 }));
      case 'HR': return [para([], { border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER, space: 1 } }, spacing: { after: 200 } })];
      case 'IMG': return [para(inlines(el, {}), { alignment: AlignmentType.CENTER })];
      case 'BUTTON': case 'SCRIPT': case 'STYLE': return [];
      case 'SECTION': case 'DIV': case 'DETAILS': case 'SUMMARY': case 'FIGURE': case 'MAIN': case 'ARTICLE': default: {
        // Containers: recurse; stray inline content becomes its own paragraph.
        const out: Block[] = [];
        let pending: ParagraphChild[] = [];
        const flush = () => { if (pending.length) out.push(para(pending, {}, ctx)); pending = []; };
        el.childNodes.forEach(n => {
          if (n.nodeType === Node.ELEMENT_NODE && isBlock(n as Element)) { flush(); out.push(...blocks(n as Element, ctx)); }
          else pending.push(...inlines(n, tag === 'SUMMARY' ? { bold: true } : {}));
        });
        flush();
        return out;
      }
    }
  }

  const isBlock = (e: Element) => /^(P|H[1-6]|UL|OL|PRE|TABLE|BLOCKQUOTE|HR|DIV|SECTION|DETAILS|SUMMARY|FIGURE|DL)$/.test(e.tagName)
    || e.classList.contains('katex-display');

  const children = blocks(root, { quote: 0 });

  const bullet = ['•', '◦', '▪'];
  const doc = new Document({
    creator: 'Redline',
    title,
    styles: {
      default: {
        document: { run: { font: 'Helvetica Neue', size: 22, color: '111216' }, paragraph: { spacing: { after: 160, line: 300 } } },
        heading1: { run: { size: 40, bold: true, color: '111216' }, paragraph: { spacing: { before: 240, after: 160 } } },
        heading2: { run: { size: 30, bold: true, color: '111216' }, paragraph: { spacing: { before: 320, after: 120 } } },
        heading3: { run: { size: 26, bold: true, color: '111216' }, paragraph: { spacing: { before: 240, after: 100 } } },
        heading4: { run: { size: 23, bold: true, color: '111216' } },
        heading5: { run: { size: 22, bold: true, color: MUTED } },
        heading6: { run: { size: 22, bold: true, color: MUTED } },
      },
    },
    numbering: {
      config: [
        { reference: 'rl-ul', levels: Array.from({ length: 9 }, (_, i) => ({ level: i, format: LevelFormat.BULLET, text: bullet[i % 3], alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (i + 1), hanging: 260 } } } })) },
        { reference: 'rl-ol', levels: Array.from({ length: 9 }, (_, i) => ({ level: i, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][i % 3], text: `%${i + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (i + 1), hanging: 300 } } } })) },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } }, children }],
  });
  return Packer.toBlob(doc);
}
