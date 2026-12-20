// Markdown → sanitised HTML, split into top-level blocks so versions can be diffed.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeKatex from 'rehype-katex';
import { toHtml } from 'hast-util-to-html';
import { visit, SKIP } from 'unist-util-visit';
import YAML from 'yaml';
import type { Root, Element, ElementContent, RootContent } from 'hast';
import { dirname, isRemote, isMarkdownPath, resolvePath } from './paths';

export interface Block {
  /** Stable identity: the block's Markdown source (or HTML when it has no source). */
  key: string;
  html: string;
  /** Plain text of the block, used for search context and notes. */
  text: string;
}

export interface Rendered {
  blocks: Block[];
  frontMatter: Record<string, unknown> | null;
  frontMatterError?: string;
}

export interface RenderOptions {
  filePath?: string;
  allowRemoteImages?: boolean;
  readImage?: (absPath: string) => Promise<string>;
}

const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), ['className', /^language-./, 'math-inline', 'math-display']],
    span: [...(defaultSchema.attributes?.span ?? []), ['className']],
    div: [...(defaultSchema.attributes?.div ?? []), ['className']],
    img: [...(defaultSchema.attributes?.img ?? []), 'width', 'height', 'align'],
    p: [...(defaultSchema.attributes?.p ?? []), 'align'],
  },
};

// ---------- Shiki (lazy, local, JS regex engine: no wasm, no network) ----------
type Highlighter = Awaited<ReturnType<typeof import('shiki')['createHighlighter']>>;
let hlPromise: Promise<Highlighter> | null = null;
async function highlighter() {
  if (!hlPromise) {
    hlPromise = (async () => {
      const shiki = await import('shiki');
      const { createJavaScriptRegexEngine } = await import('shiki/engine/javascript');
      return shiki.createHighlighter({ themes: ['github-light', 'github-dark'], langs: [], engine: createJavaScriptRegexEngine() });
    })();
  }
  return hlPromise;
}
const LANG_ALIASES: Record<string, string> = { sh: 'bash', shell: 'bash', zsh: 'bash', js: 'javascript', ts: 'typescript', py: 'python', yml: 'yaml', rs: 'rust', md: 'markdown', text: 'plaintext', txt: 'plaintext' };

async function highlight(code: string, rawLang: string): Promise<Element | null> {
  try {
    const hl = await highlighter();
    const { bundledLanguages } = await import('shiki');
    let lang = LANG_ALIASES[rawLang] ?? rawLang;
    if (lang && lang !== 'plaintext' && lang in bundledLanguages) {
      if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(lang as never);
    } else lang = 'plaintext';
    const root = hl.codeToHast(code, { lang, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false }) as Root;
    const pre = root.children.find((c): c is Element => c.type === 'element' && c.tagName === 'pre');
    return pre ?? null;
  } catch {
    return null;
  }
}

function textOf(node: ElementContent | RootContent): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) return (node.children as ElementContent[]).map(textOf).join('');
  return '';
}

export function splitFrontMatter(src: string): { yaml: string | null; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)[ \t]*(\r?\n|$)/.exec(src);
  return m ? { yaml: m[1], body: src.slice(m[0].length) } : { yaml: null, body: src };
}

export async function renderMarkdown(src: string, opts: RenderOptions = {}): Promise<Rendered> {
  const { yaml } = splitFrontMatter(src);
  let frontMatter: Record<string, unknown> | null = null;
  let frontMatterError: string | undefined;
  if (yaml !== null) {
    try {
      const v = YAML.parse(yaml);
      frontMatter = v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v };
    } catch (e) {
      frontMatterError = String((e as Error).message ?? e);
    }
  }
  const baseDir = opts.filePath ? dirname(opts.filePath) : '';

  const enhance = () => async (tree: Root) => {
    const jobs: Promise<void>[] = [];
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName === 'pre' && parent && index !== undefined) {
        const code = node.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
        if (!code) return;
        const cls = ((code.properties?.className as string[]) ?? []).find(c => c.startsWith('language-'));
        const lang = cls ? cls.slice(9).toLowerCase() : '';
        const source = textOf(code).replace(/\n$/, '');
        if (lang === 'mermaid') {
          parent.children[index] = { type: 'element', tagName: 'div', properties: { className: ['rl-mermaid'], dataSource: source }, children: [{ type: 'element', tagName: 'pre', properties: {}, children: [{ type: 'text', value: source }] }], position: node.position };
          return SKIP;
        }
        const copyBtn: Element = { type: 'element', tagName: 'button', properties: { className: ['rl-copy'], type: 'button', dataNoanchor: 'true' }, children: [{ type: 'text', value: 'Copy' }] };
        const wrapper: Element = { type: 'element', tagName: 'div', properties: { className: ['rl-code'], dataLang: lang || 'text' }, children: [copyBtn, node], position: node.position };
        parent.children[index] = wrapper;
        jobs.push(highlight(source, lang).then(pre => { if (pre) wrapper.children = [copyBtn, pre]; }));
        return SKIP;
      }
      if (node.tagName === 'img') {
        const src = String(node.properties?.src ?? '');
        if (!src || src.startsWith('data:')) return;
        if (isRemote(src)) {
          if (!opts.allowRemoteImages) {
            node.tagName = 'span';
            node.properties = { className: ['rl-blocked-img'], title: src, dataRemoteSrc: src };
            node.children = [{ type: 'text', value: `Remote image blocked: ${String(node.properties?.alt ?? src)}` }];
          }
          return;
        }
        const abs = resolvePath(baseDir, decodeURI(src.split(/[?#]/)[0]));
        node.properties = { ...node.properties, src: '', dataLocalSrc: abs };
        if (opts.readImage) {
          jobs.push(opts.readImage(abs).then(url => { node.properties!.src = url; }).catch(() => { node.properties!.className = ['rl-broken-img']; node.properties!.alt = `Image not found: ${src}`; }));
        }
      }
      if (node.tagName === 'a') {
        const href = String(node.properties?.href ?? '');
        if (!href || href.startsWith('#')) return;
        if (isRemote(href)) node.properties = { ...node.properties, dataExternal: 'true' };
        else {
          const [p, frag] = href.split('#');
          if (isMarkdownPath(decodeURI(p))) node.properties = { ...node.properties, dataMdLink: resolvePath(baseDir, decodeURI(p)), dataFrag: frag ?? '' };
        }
      }
    });
    await Promise.all(jobs);
  };

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ['yaml', 'toml'])
    .use(remarkMath)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, schema as never)
    .use(rehypeSlug)
    .use(rehypeKatex, { throwOnError: false } as never)
    .use(enhance);

  const tree = (await processor.run(processor.parse(src))) as Root;
  const blocks: Block[] = [];
  for (const child of tree.children) {
    if (child.type === 'text' && !child.value.trim()) continue;
    if (child.type === 'comment' || child.type === 'doctype') continue;
    const html = toHtml(child as never);
    const pos = child.position;
    const key = pos?.start.offset !== undefined && pos.end.offset !== undefined ? src.slice(pos.start.offset, pos.end.offset) : html;
    blocks.push({ key, html, text: textOf(child) });
  }
  return { blocks, frontMatter, frontMatterError };
}
