import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Download, FileText, FolderOpen, GitCompareArrows, MessageSquarePlus, MessageSquareText, PanelLeft, Pin, Search, Settings2, SquarePen, X } from 'lucide-react';
import { api, devPoll, isTauri, on, openExternal, pickFile, pickFolder, pickSavePath, type TreeEntry } from '@/lib/api';
import { renderMarkdown, type Rendered } from '@/lib/markdown';
import { composeDiff, composeRead, frontMatterHtml } from '@/lib/compose';
import { diffBlocks, type DiffEntry } from '@/lib/diff';
import { buildTextIndex, findAll, headingBefore, offsetsOf, rangeFor, renderMermaid, scrollRangeIntoView, setHighlight, styledHtml, writeRichClipboard, type TextIndex } from '@/lib/dom';
import { anchorNote, newNote, notesAsPrComment, notesAsPrompt, type Note } from '@/lib/notes';
import { NotesRail, type PlacedNote } from '@/components/Notes';
import { buildStandaloneHtml, paginate, PAGE_SIZES, type PageSize } from '@/lib/export';
import { basename, dirname, inside, sep, trimTrailingSep } from '@/lib/paths';
import { isMac, kbd } from '@/lib/platform';

async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
import { isDarkTheme, resolveTheme, useSettings, useSystemDark, type ThemeChoice } from '@/lib/settings';
import { Sidebar, pinnedDocs, type HeadingItem } from '@/components/Sidebar';
import { Button, MenuItem, Popover, Segmented } from '@/components/ui';
import { Logo } from '@/components/Logo';

interface Version { text: string; rendered: Rendered; at: number }
interface DocHist {
  versions: Version[];
  pinned: Version | null;
  /** Diff of the newest version against the one shown before it (for highlights). */
  lastEntries: DiffEntry[] | null;
  flash: boolean;
}
type DiffBase = 'last' | 'open' | 'pinned';
type ScrollIntent = { kind: 'keep' } | { kind: 'restore'; top: number } | { kind: 'top' } | { kind: 'frag'; id: string };

const MAX_VERSIONS = 30;
const FLASH_MS = 4500;
const flatFiles = (t: TreeEntry[]): string[] => t.flatMap(e => (e.is_dir ? flatFiles(e.children) : [e.path]));
const allSame = (r: Rendered): DiffEntry[] => r.blocks.map(b => ({ kind: 'same', block: b }));
const timeAgo = (t: number) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : new Date(t).toLocaleTimeString(); };

export default function App() {
  const [settings, update] = useSettings();
  const systemDark = useSystemDark();
  const theme = resolveTheme(settings.theme, systemDark);
  const hist = useRef(new Map<string, DocHist>());
  const [path, setPath] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const bump = () => setRev(r => r + 1);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLDivElement>(null);
  const scrollIntent = useRef<ScrollIntent>({ kind: 'top' });
  const pathRef = useRef<string | null>(null);
  pathRef.current = path;

  // folder mode
  const [folder, setFolder] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const folderRef = useRef<string | null>(null);
  folderRef.current = folder;
  const treeRef = useRef<TreeEntry[]>([]);
  treeRef.current = tree;

  // navigation history
  const nav = useRef<{ stack: string[]; idx: number }>({ stack: [], idx: -1 });

  // view state
  const [mode, setMode] = useState<'read' | 'diff'>('read');
  const [diffBase, setDiffBase] = useState<DiffBase>('last');

  const notify = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast(t => (t === msg ? null : t)), 3500); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  // ---------- loading ----------
  const render = useCallback((text: string, p: string) =>
    renderMarkdown(text, { filePath: p, allowRemoteImages: settings.allowRemoteImages, readImage: api.readImage }), [settings.allowRemoteImages]);

  const loadSeq = useRef(0);
  const flashTimer = useRef<number>(0);
  /** Read a file, add a version if it changed, and show it. */
  const loadFile = useCallback(async (p: string, reason: 'open' | 'reload', frag?: string) => {
    const seq = ++loadSeq.current;
    let text: string;
    try { text = await api.readText(p); } catch (e) {
      if (reason === 'reload') { notify(`${basename(p)} is missing or unreadable — showing the last version.`); return; }
      setError(String(e)); return;
    }
    const h = hist.current.get(p) ?? { versions: [], pinned: null, lastEntries: null, flash: false };
    const last = h.versions.at(-1);
    if (last && last.text === text) {
      if (reason === 'reload') return;
      h.flash = false; // re-opened unchanged
    } else {
      const rendered = await render(text, p);
      if (seq !== loadSeq.current) return; // superseded
      h.versions.push({ text, rendered, at: Date.now() });
      if (h.versions.length > MAX_VERSIONS) h.versions.splice(1, 1); // keep the "when opened" version
      h.lastEntries = last ? diffBlocks(last.rendered.blocks, rendered.blocks) : null;
      h.flash = !!last;
      if (last) {
        clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => { h.flash = false; scrollIntent.current = { kind: 'restore', top: scroller.current?.scrollTop ?? 0 }; bump(); }, FLASH_MS);
      }
    }
    if (seq !== loadSeq.current) return;
    hist.current.set(p, h);
    const same = pathRef.current === p;
    scrollIntent.current = frag ? { kind: 'frag', id: frag } : same ? { kind: 'restore', top: scroller.current?.scrollTop ?? 0 } : { kind: 'top' };
    setError(null);
    setPath(p);
    setDirty(d => { if (!d.has(p)) return d; const n = new Set(d); n.delete(p); return n; });
    document.title = `${basename(p)} — Redline`;
    bump();
  }, [render, notify]);

  const openFile = useCallback(async (p: string, opts: { push?: boolean; frag?: string } = {}) => {
    const old = pathRef.current;
    const f = folderRef.current;
    if (old && old !== p && !inside(old, f)) api.unwatch(old);
    await loadFile(p, 'open', opts.frag);
    if (!inside(p, f)) api.watch(p);
    if (opts.push !== false && nav.current.stack[nav.current.idx] !== p) {
      nav.current.stack = nav.current.stack.slice(0, nav.current.idx + 1).concat(p);
      nav.current.idx = nav.current.stack.length - 1;
    }
    setMode(m => (old !== p ? 'read' : m));
  }, [loadFile]);

  const refreshTree = useCallback(async () => {
    const f = folderRef.current;
    if (f) setTree(await api.listTree(f));
  }, []);

  const openFolder = useCallback(async (dir: string) => {
    if (folderRef.current) api.unwatch(folderRef.current);
    setFolder(dir);
    folderRef.current = dir;
    const t = await api.listTree(dir);
    setTree(t);
    setDirty(new Set());
    api.watch(dir);
    update({ sidebar: true });
    const first = pinnedDocs(t)[0]?.path ?? flatFiles(t)[0];
    if (first) openFile(first);
  }, [openFile, update]);

  const openPath = useCallback(async (raw: string) => {
    const p = trimTrailingSep(raw);
    const kind = await api.pathKind(p);
    if (kind === 'missing') { notify(`Not found: ${p}`); return; }
    if (kind === 'dir') openFolder(p);
    else openFile(p);
  }, [openFile, openFolder, notify]);

  // re-render all versions of the current doc when remote-image permission changes
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const p = pathRef.current, h = p ? hist.current.get(p) : null;
    if (!p || !h) return;
    Promise.all(h.versions.map(async v => { v.rendered = await render(v.text, p); })).then(() => { scrollIntent.current = { kind: 'restore', top: scroller.current?.scrollTop ?? 0 }; bump(); });
  }, [render]);

  // file system changes (live reload, changed dots, new files)
  const treeTimer = useRef(0);
  const onFsChange = useCallback((paths: string[]) => {
    const cur = pathRef.current, f = folderRef.current;
    const uniq = [...new Set(paths)];
    if (cur && uniq.includes(cur)) setTimeout(() => loadFile(cur, 'reload'), 60);
    if (f) {
      const others = uniq.filter(p => p !== cur && inside(p, f));
      if (others.length) setDirty(d => { const n = new Set(d); others.forEach(p => n.add(p)); return n; });
      clearTimeout(treeTimer.current);
      treeTimer.current = window.setTimeout(refreshTree, 300);
    }
  }, [loadFile, refreshTree]);
  useEffect(() => {
    let un: (() => void) | undefined;
    on<string[]>('fs-change', onFsChange).then(f => (un = f));
    const stop = devPoll(() => [...new Set([...(pathRef.current ? [pathRef.current] : []), ...flatFiles(treeRef.current)])], onFsChange);
    return () => { un?.(); stop(); };
  }, [onFsChange]);

  // initial / external open requests (file association, CLI, second instance)
  const openPathRef = useRef(openPath);
  openPathRef.current = openPath;
  useEffect(() => {
    const drain = async () => { const ps = await api.takePendingOpen(); if (ps.length) openPathRef.current(ps[ps.length - 1]); };
    drain();
    let un: (() => void) | undefined;
    on('open-paths', drain).then(f => (un = f));
    const q = new URLSearchParams(location.search).get('open');
    if (!isTauri && q) openPathRef.current(q);
    return () => un?.();
  }, []);

  // drag and drop
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    import('@tauri-apps/api/webview').then(({ getCurrentWebview }) => getCurrentWebview().onDragDropEvent(ev => {
      const p = ev.payload;
      if (p.type === 'enter' || p.type === 'over') setDragging(true);
      else if (p.type === 'leave') setDragging(false);
      else if (p.type === 'drop') { setDragging(false); if (p.paths[0]) openPathRef.current(p.paths[0]); }
    })).then(f => (un = f));
    return () => un?.();
  }, []);

  // ---------- view html ----------
  const h = path ? hist.current.get(path) : undefined;
  const cur = h?.versions.at(-1);
  const diffBaseVersion = useMemo(() => {
    if (!h) return null;
    if (diffBase === 'pinned') return h.pinned;
    if (diffBase === 'open') return h.versions.length > 1 ? h.versions[0] : null;
    return h.versions.length > 1 ? h.versions[h.versions.length - 2] : null;
  }, [h, diffBase, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const html = useMemo(() => {
    if (!h || !cur) return '';
    const fm = frontMatterHtml(cur.rendered.frontMatter, cur.rendered.frontMatterError);
    if (mode === 'diff') {
      const entries = diffBaseVersion ? diffBlocks(diffBaseVersion.rendered.blocks, cur.rendered.blocks) : allSame(cur.rendered);
      return fm + composeDiff(entries);
    }
    return fm + composeRead(h.lastEntries ?? allSame(cur.rendered), h.flash);
  }, [h, cur, mode, diffBaseVersion, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  const [textIndex, setTextIndex] = useState<TextIndex | null>(null);
  const [changeEls, setChangeEls] = useState<HTMLElement[]>([]);
  const [changeIdx, setChangeIdx] = useState(-1);

  useLayoutEffect(() => {
    const a = article.current, s = scroller.current;
    if (!a || !s) return;
    const intent = scrollIntent.current;
    if (intent.kind === 'top') s.scrollTop = 0;
    else if (intent.kind === 'restore') s.scrollTop = intent.top;
    else if (intent.kind === 'frag') {
      const el = document.getElementById(intent.id) ?? document.getElementById('user-content-' + intent.id);
      if (el) s.scrollTop += el.getBoundingClientRect().top - s.getBoundingClientRect().top - 16; else s.scrollTop = 0;
    }
    scrollIntent.current = { kind: 'keep' };
    // WebKit can move the scroll position after a large innerHTML swap (and as
    // diagrams/images settle). Hold the intended position briefly unless the user scrolls.
    if (intent.kind !== 'keep') {
      const target = s.scrollTop;
      let alive = true;
      const stop = () => { alive = false; };
      ['wheel', 'keydown', 'mousedown', 'touchstart'].forEach(ev => s.addEventListener(ev, stop, { once: true, passive: true }));
      const until = performance.now() + 900;
      const hold = () => { if (!alive) return; if (Math.abs(s.scrollTop - target) > 1) s.scrollTop = target; if (performance.now() < until) requestAnimationFrame(hold); };
      requestAnimationFrame(hold);
    }
    setHeadings(Array.from(a.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id]')).filter(x => !x.closest('.rl-diff-removed')).map(x => ({ id: x.id, text: x.textContent ?? '', level: Number(x.tagName[1]) })));
    setChangeEls(Array.from(a.querySelectorAll<HTMLElement>('[data-chg]')));
    setChangeIdx(-1);
    setTextIndex(buildTextIndex(a));
    renderMermaid(a, isDarkTheme(theme)).then(() => setTextIndex(buildTextIndex(a)));
  }, [html]); // eslint-disable-line react-hooks/exhaustive-deps

  // re-theme diagrams
  useEffect(() => {
    const a = article.current;
    if (!a) return;
    a.querySelectorAll<HTMLElement>('.rl-mermaid[data-done]').forEach(el => { delete el.dataset.done; });
    renderMermaid(a, isDarkTheme(theme));
  }, [theme]);

  // outline: track current section
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    const f = () => {
      const top = s.getBoundingClientRect().top + 80;
      let c: string | null = null;
      for (const x of headings) {
        const el = document.getElementById(x.id);
        if (el && el.getBoundingClientRect().top <= top) c = x.id; else if (el) break;
      }
      setActiveHeading(c ?? headings[0]?.id ?? null);
    };
    f();
    s.addEventListener('scroll', f, { passive: true });
    return () => s.removeEventListener('scroll', f);
  }, [headings]);

  const jumpTo = (id: string) => {
    const el = document.getElementById(id) ?? document.getElementById('user-content-' + id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---------- change navigation ----------
  const gotoChange = (d: number) => {
    if (!changeEls.length) return;
    const i = changeIdx < 0 ? (d > 0 ? 0 : changeEls.length - 1) : (changeIdx + d + changeEls.length) % changeEls.length;
    setChangeIdx(i);
    const el = changeEls[i];
    changeEls.forEach(e => e.classList.remove('rl-nav-target'));
    el.classList.add('rl-nav-target');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el.classList.remove('rl-nav-target'), 1600);
  };

  // ---------- search ----------
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => (textIndex && searchOpen ? findAll(textIndex, query) : []), [textIndex, query, searchOpen]);
  useEffect(() => {
    if (!textIndex || !matches.length) { setHighlight('rl-search', []); setHighlight('rl-search-current', []); return; }
    const i = Math.min(current, matches.length - 1);
    const ranges = matches.map(([s, e]) => rangeFor(textIndex, s, e)).filter((r): r is Range => !!r);
    setHighlight('rl-search', ranges);
    const c = ranges[i];
    setHighlight('rl-search-current', c ? [c] : []);
    if (c && scroller.current) scrollRangeIntoView(c, scroller.current);
  }, [matches, current, textIndex]);
  const openSearch = () => { setSearchOpen(true); setTimeout(() => searchInput.current?.select(), 0); };
  const step = (d: number) => matches.length && setCurrent(c => (c + d + matches.length) % matches.length);

  // ---------- exports ----------
  const exportPdf = async () => {
    if (!article.current || !path) return;
    document.getElementById('rl-print-host')?.remove();
    // On macOS save straight to a file; elsewhere fall back to the system print dialog.
    let target: string | null = null;
    if (isTauri && isMac) {
      target = await pickSavePath(`${dirname(path)}${sep(path)}${basename(path).replace(/\.[^.]+$/, '')}.pdf`, 'pdf');
      if (!target) return;
    }
    const size = settings.pageSize as PageSize;
    const host = paginate(article.current, size, settings.pageNumbers, settings.fontSize);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (target) {
      notify('Saving PDF…');
      try {
        await api.savePdf(target, PAGE_SIZES[size].w, PAGE_SIZES[size].h);
        // The print job finishes in the background: wait until the file stops growing.
        let last = -1;
        for (let i = 0; i < 200; i++) {
          await new Promise(r => setTimeout(r, 150));
          const n = await api.fileSize(target);
          if (n > 0 && n === last) break;
          last = n;
        }
        notify(last > 0 ? `Exported ${basename(target)}` : 'PDF export failed');
      } catch (e) { notify(`PDF export failed: ${e}`); }
      host.remove();
      return;
    }
    window.addEventListener('afterprint', () => host.remove(), { once: true });
    await api.print();
  };

  const pinSnapshot = () => {
    if (!h || !cur) return;
    h.pinned = cur;
    setDiffBase('pinned');
    notify('Snapshot pinned — the diff view can now compare against it.');
    bump();
  };

  const goHistory = (d: number) => {
    const n = nav.current, i = n.idx + d;
    if (i < 0 || i >= n.stack.length) return;
    n.idx = i;
    openFile(n.stack[i], { push: false });
  };

  const installCli = async () => {
    try {
      notify(await api.installCli());
    } catch (e) { notify(String(e)); }
  };

  // ---------- review notes (sidecar store, never the .md file) ----------
  const [reviewMode, setReviewMode] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const notesPath = useRef<string | null>(null);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [selBtn, setSelBtn] = useState<{ x: number; y: number; start: number; end: number; heading: string } | null>(null);
  const [composer, setComposer] = useState<{ y: number; start: number; end: number; heading: string; quote: string } | null>(null);
  const [placed, setPlaced] = useState<PlacedNote[]>([]);
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    notesPath.current = null;
    setNotes([]); setComposer(null); setSelBtn(null);
    if (!path) return;
    api.loadNotes(path).then(d => {
      const list = (d as { notes?: Note[] } | null)?.notes ?? [];
      notesPath.current = path;
      setNotes(list);
      if (list.length) setReviewMode(true);
    }).catch(() => { notesPath.current = path; });
  }, [path]);
  const saveNotes = (next: Note[]) => {
    setNotes(next);
    if (path && notesPath.current === path) api.saveNotes(path, { version: 1, file: path, notes: next });
  };

  const anchored = useMemo(() => (textIndex && mode === 'read' ? notes.map(n => anchorNote(textIndex.text, n)) : []), [textIndex, notes, mode]);
  const placeNotes = useCallback(() => {
    const w = wrapper.current;
    if (!w || !textIndex || mode !== 'read') { setPlaced([]); setHighlight('rl-note', []); setHighlight('rl-note-active', []); return; }
    const top = w.getBoundingClientRect().top;
    const out: PlacedNote[] = [], ranges: Range[] = [], act: Range[] = [];
    for (const a of anchored) {
      if (a.outdated) continue;
      const r = rangeFor(textIndex, a.start, a.start + a.note.quote.length);
      if (!r) continue;
      ranges.push(r);
      if (a.note.id === activeNote) act.push(r);
      out.push({ a, y: r.getBoundingClientRect().top - top - 6 });
    }
    out.sort((x, y) => x.y - y.y);
    setPlaced(out);
    setHighlight('rl-note', reviewMode ? ranges : []);
    setHighlight('rl-note-active', reviewMode ? act : []);
  }, [anchored, textIndex, mode, reviewMode, activeNote]);
  useLayoutEffect(() => { placeNotes(); }, [placeNotes, settings.width, settings.fontSize, settings.sidebar]);
  useEffect(() => { window.addEventListener('resize', placeNotes); return () => window.removeEventListener('resize', placeNotes); }, [placeNotes]);

  const onArticleMouseUp = () => {
    if (!reviewMode || mode !== 'read' || !textIndex || !article.current || !wrapper.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { setSelBtn(null); return; }
    const range = sel.getRangeAt(0);
    if (!article.current.contains(range.commonAncestorContainer)) return;
    const off = offsetsOf(textIndex, range);
    if (!off || !textIndex.text.slice(off[0], off[1]).trim()) { setSelBtn(null); return; }
    const rect = range.getBoundingClientRect(), w = wrapper.current.getBoundingClientRect();
    setSelBtn({ x: rect.right - w.left, y: rect.top - w.top - 34, start: off[0], end: off[1], heading: headingBefore(article.current, range.startContainer) });
  };
  const startComment = () => {
    if (!selBtn || !textIndex) return;
    // Snap to word boundaries so quotes never cut a word in half.
    const t = textIndex.text;
    let { start, end } = selBtn;
    while (start > 0 && /\w/.test(t[start - 1]) && /\w/.test(t[start])) start--;
    while (end < t.length && /\w/.test(t[end]) && /\w/.test(t[end - 1])) end++;
    while (start < end && /\s/.test(t[start])) start++;
    while (end > start && /\s/.test(t[end - 1])) end--;
    setComposer({ y: selBtn.y + 28, start, end, heading: selBtn.heading, quote: t.slice(start, end) });
    setSelBtn(null);
  };
  const saveComposer = (comment: string) => {
    if (!composer || !textIndex) return;
    const n = newNote(textIndex.text, composer.start, composer.end, composer.heading, comment.trim());
    saveNotes([...notes, n]);
    setComposer(null);
    setActiveNote(n.id);
    window.getSelection()?.removeAllRanges();
  };
  const selectNote = (id: string) => {
    setActiveNote(id);
    const a = anchored.find(x => x.note.id === id);
    if (a && textIndex && scroller.current && !a.outdated) { const r = rangeFor(textIndex, a.start, a.start + a.note.quote.length); if (r) scrollRangeIntoView(r, scroller.current); }
  };

  const [notesMenu, setNotesMenu] = useState(false);
  const closeNotesMenu = useCallback(() => setNotesMenu(false), []);
  const copyNotes = async (kind: 'prompt' | 'pr') => {
    if (!path) return;
    const all = textIndex ? notes.map(n => anchorNote(textIndex.text, n)) : [];
    const text = kind === 'prompt' ? notesAsPrompt(basename(path), all) : notesAsPrComment(basename(path), all);
    await navigator.clipboard.writeText(text);
    setNotesMenu(false);
    notify(kind === 'prompt' ? `Copied ${notes.length} note${notes.length === 1 ? '' : 's'} as an agent prompt.` : 'Copied as a PR comment.');
  };

  // ---------- rich copy ----------
  /** Inline computed styles (always light colours, so pastes look right anywhere). */
  const richHtml = (makeClone: () => Node) => {
    const a = article.current!;
    a.setAttribute('data-theme', 'light');
    try { return styledHtml(a, makeClone); } finally { a.removeAttribute('data-theme'); }
  };
  const onArticleCopy = (e: React.ClipboardEvent) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !article.current) return;
    const range = sel.getRangeAt(0);
    e.preventDefault();
    e.clipboardData.setData('text/html', richHtml(() => range.cloneContents()));
    e.clipboardData.setData('text/plain', sel.toString());
  };
  const copySection = async (id: string) => {
    const hEl = document.getElementById(id);
    const block = hEl?.closest<HTMLElement>('.rl-block');
    if (!hEl || !block) return;
    const level = Number(hEl.tagName[1]);
    const blocks: HTMLElement[] = [block];
    for (let n = block.nextElementSibling as HTMLElement | null; n; n = n.nextElementSibling as HTMLElement | null) {
      const first = n.firstElementChild;
      if (first && /^H[1-6]$/.test(first.tagName) && Number(first.tagName[1]) <= level) break;
      if (n.classList.contains('rl-block')) blocks.push(n);
    }
    const html = richHtml(() => { const f = document.createDocumentFragment(); blocks.forEach(b => f.appendChild(b.cloneNode(true))); return f; });
    await writeRichClipboard(html, blocks.map(b => b.innerText).join('\n\n'));
    notify(`Copied “${hEl.textContent}” as rich text.`);
  };

  // ---------- standalone HTML ----------
  const exportHtml = async () => {
    if (!article.current || !path) return;
    const name = basename(path).replace(/\.[^.]+$/, '');
    const title = article.current.querySelector('h1')?.textContent?.trim() || name;
    const html = buildStandaloneHtml(article.current, title, theme, { '--rl-font-size': `${settings.fontSize}px`, '--rl-width': `${settings.width}px` });
    if (!isTauri) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      a.download = `${name}.html`;
      a.click();
      return;
    }
    const target = await pickSavePath(`${dirname(path)}${sep(path)}${name}.html`, 'html');
    if (!target) return;
    try { await api.writeExport(target, html); notify(`Exported ${basename(target)}`); } catch (e) { notify(String(e)); }
  };
  // ---------- Word (.docx) ----------
  const exportDocx = async () => {
    if (!article.current || !path) return;
    const name = basename(path).replace(/\.[^.]+$/, '');
    const title = article.current.querySelector('h1')?.textContent?.trim() || name;
    let target: string | null = null;
    if (isTauri) { target = await pickSavePath(`${dirname(path)}${sep(path)}${name}.docx`, 'docx'); if (!target) return; }
    notify('Building Word document…');
    try {
      const { buildDocx } = await import('@/lib/docx');
      const blob = await buildDocx(article.current, title);
      if (!target) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${name}.docx`;
        a.click();
        return;
      }
      await api.writeExportBytes(target, await blobToBase64(blob));
      notify(`Exported ${basename(target)}`);
    } catch (e) { notify(`Word export failed: ${e}`); }
  };
  const [exportMenu, setExportMenu] = useState(false);
  const closeExportMenu = useCallback(() => setExportMenu(false), []);

  // ---------- commands ----------
  const commands = useRef<Record<string, () => void>>({});
  commands.current = {
    'open-file': async () => { const p = await pickFile(); if (p) openPath(p); },
    'open-folder': async () => { const p = await pickFolder(); if (p) openFolder(p); },
    'export-pdf': exportPdf,
    find: openSearch,
    'toggle-sidebar': () => update({ sidebar: !settings.sidebar }),
    'zoom-in': () => update({ fontSize: Math.min(26, settings.fontSize + 1) }),
    'zoom-out': () => update({ fontSize: Math.max(11, settings.fontSize - 1) }),
    'toggle-diff': () => { scrollIntent.current = { kind: 'restore', top: scroller.current?.scrollTop ?? 0 }; setMode(m => (m === 'diff' ? 'read' : 'diff')); },
    'next-change': () => gotoChange(1),
    'prev-change': () => gotoChange(-1),
    'go-back': () => goHistory(-1),
    'go-forward': () => goHistory(1),
    'install-cli': installCli,
    'toggle-review': () => { setReviewMode(r => !r); setSelBtn(null); setComposer(null); },
    'export-html': exportHtml,
    'export-docx': exportDocx,
    'open-in-editor': async () => {
      if (!path || !isTauri) return;
      try { notify(`Opened in ${await api.openInEditor(path)}`); } catch (e) { notify(String(e)); }
    },
  };
  useEffect(() => {
    let un: (() => void) | undefined;
    // A shortcut can arrive both as a native menu event and as a keydown (Windows/Linux);
    // run it once whichever comes first.
    let last = { id: '', at: 0 };
    const runOnce = (id: string) => {
      const now = performance.now();
      if (id === last.id && now - last.at < 400) return;
      last = { id, at: now };
      commands.current[id]?.();
    };
    on<string>('menu', runOnce).then(f => (un = f));
    const keys: Record<string, string> = { e: 'open-in-editor', o: 'open-file', p: 'export-pdf', f: 'find', '\\': 'toggle-sidebar', '=': 'zoom-in', '-': 'zoom-out', d: 'toggle-diff', ']': 'next-change', '[': 'prev-change' };
    const shiftKeys: Record<string, string> = { '+': 'zoom-in', o: 'open-folder', O: 'open-folder', r: 'toggle-review', R: 'toggle-review', e: 'export-html', E: 'export-html', w: 'export-docx', W: 'export-docx' };
    const kd = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSearchOpen(false); setSelBtn(null); return; }
      const inField = (e.target as HTMLElement)?.closest?.('input, textarea');
      // Unmodified n / p step through changes, like a code review tool.
      if (!inField && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'n') { commands.current['next-change'](); return; }
        if (e.key === 'N' || e.key === 'p') { commands.current['prev-change'](); return; }
      }
      // macOS app: native menu accelerators do it. Windows/Linux: handle here too, so
      // WebView2/WebKitGTK built-ins (Ctrl+F find bar, Ctrl+P print) never run first;
      // runOnce drops the matching menu event if it also arrives.
      if (isTauri && isMac) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      const id = e.altKey
        ? (e.key === 'ArrowLeft' ? 'go-back' : e.key === 'ArrowRight' ? 'go-forward' : undefined)
        : e.shiftKey ? shiftKeys[e.key] : keys[e.key];
      if (!id || (!isTauri && e.altKey)) return;
      e.preventDefault();
      runOnce(id);
    };
    window.addEventListener('keydown', kd);
    return () => { un?.(); window.removeEventListener('keydown', kd); };
  }, []);

  // ---------- clicks inside the document ----------
  const onArticleClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const copy = t.closest<HTMLElement>('.rl-copy');
    if (copy) {
      const code = copy.parentElement?.querySelector('pre')?.innerText ?? '';
      navigator.clipboard.writeText(code.replace(/\n$/, ''));
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1200);
      return;
    }
    const a = t.closest<HTMLAnchorElement>('a');
    if (!a) return;
    const href = a.getAttribute('href') ?? '';
    e.preventDefault();
    if (a.dataset.external) openExternal(href);
    else if (a.dataset.mdLink) {
      const target = a.dataset.mdLink, frag = a.dataset.frag || undefined;
      if (target === pathRef.current) { if (frag) jumpTo(frag); }
      else api.pathKind(target).then(k => (k === 'file' ? openFile(target, { frag }) : notify(`Linked file not found: ${basename(target)}`)));
    } else if (href.startsWith('#')) jumpTo(decodeURIComponent(href.slice(1)));
  };

  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const changeCount = changeEls.length;
  const canBack = nav.current.idx > 0, canFwd = nav.current.idx < nav.current.stack.length - 1;

  return (
    <div className="flex h-full flex-col">
      <header className="chrome flex h-11 flex-none items-center gap-1 border-b px-2" data-tauri-drag-region>
        <Button title={kbd('Toggle sidebar (⌘\\)')} onClick={() => commands.current['toggle-sidebar']()}><PanelLeft size={16} /></Button>
        <Button title={kbd('Back (⌘⌥←)')} disabled={!canBack} onClick={() => goHistory(-1)}><ArrowLeft size={15} /></Button>
        <Button title={kbd('Forward (⌘⌥→)')} disabled={!canFwd} onClick={() => goHistory(1)}><ArrowRight size={15} /></Button>
        <div className="mx-2 flex min-w-0 flex-1 items-center gap-2 text-[13px]" data-tauri-drag-region>
          <span className="truncate font-semibold" data-tauri-drag-region title={path ?? ''}>{path ? basename(path) : 'Redline'}</span>
          {cur && h && h.versions.length > 1 && <span className="muted flex-none text-[11.5px]" data-tauri-drag-region>v{h.versions.length} · updated {timeAgo(cur.at)}</span>}
        </div>
        {path && (
          <div className="flex items-center gap-0.5">
            <span className="muted mr-1 text-[12px] tabular-nums" title="Changes in this view">
              {changeCount ? <><b style={{ color: 'var(--rl-red)' }}>{changeCount}</b> change{changeCount > 1 ? 's' : ''}</> : 'No changes'}
            </span>
            <Button title={kbd('Previous change (⌘[ or p)')} disabled={!changeCount} onClick={() => gotoChange(-1)}><ChevronUp size={15} /></Button>
            <Button title={kbd('Next change (⌘] or n)')} disabled={!changeCount} onClick={() => gotoChange(1)}><ChevronDown size={15} /></Button>
            <div className="mx-1 h-5 border-l hairline" />
            <Button title={kbd('Diff view (⌘D)')} on={mode === 'diff'} onClick={() => commands.current['toggle-diff']()}><GitCompareArrows size={15} /> Diff</Button>
            {mode === 'diff' && (
              <select className="field h-7 py-0 text-[12px]" value={diffBase} onChange={e => { scrollIntent.current = { kind: 'restore', top: scroller.current?.scrollTop ?? 0 }; setDiffBase(e.target.value as DiffBase); }} title="Compare against">
                <option value="last">since last reload</option>
                <option value="open">since opened</option>
                <option value="pinned" disabled={!h?.pinned}>since pinned snapshot</option>
              </select>
            )}
            <Button title="Pin a snapshot of this version to diff against later" on={!!h?.pinned && h.pinned === cur} onClick={pinSnapshot}><Pin size={14} /></Button>
            <div className="mx-1 h-5 border-l hairline" />
          </div>
        )}
        {path && (
          <div className="relative flex items-center">
            <Button title={kbd('Review mode: select text to add a note (⌘⇧R)')} on={reviewMode} onClick={() => commands.current['toggle-review']()}>
              <MessageSquareText size={15} />{notes.length > 0 && <span className="tabular-nums">{notes.length}</span>}
            </Button>
            {notes.length > 0 && <Button title="Copy notes" onClick={() => setNotesMenu(o => !o)} className="min-w-5 px-0.5"><ChevronDown size={12} /></Button>}
            <Popover open={notesMenu} onClose={closeNotesMenu} className="right-0 top-9 w-[230px] p-1 text-[13px]">
              <MenuItem onClick={() => copyNotes('prompt')}>Copy as prompt</MenuItem>
              <MenuItem onClick={() => copyNotes('pr')}>Copy as PR comment</MenuItem>
            </Popover>
          </div>
        )}
        {isTauri && <Button title={kbd('Open in editor (⌘E)')} onClick={() => commands.current['open-in-editor']()} disabled={!path}><SquarePen size={15} /></Button>}
        <Button title={kbd('Find (⌘F)')} onClick={openSearch} disabled={!path}><Search size={15} /></Button>
        <div className="relative">
          <Button title="Export" onClick={() => setExportMenu(o => !o)} disabled={!path} on={exportMenu}><Download size={15} /></Button>
          <Popover open={exportMenu} onClose={closeExportMenu} className="right-0 top-9 w-[250px] p-1 text-[13px]">
            <MenuItem hint={kbd('⌘P')} onClick={() => { setExportMenu(false); exportPdf(); }}>Export PDF…</MenuItem>
            <MenuItem hint={kbd('⌘⇧W')} onClick={() => { setExportMenu(false); exportDocx(); }}>Export Word document…</MenuItem>
            <MenuItem hint={kbd('⌘⇧E')} onClick={() => { setExportMenu(false); exportHtml(); }}>Export standalone HTML…</MenuItem>
          </Popover>
        </div>
        <div className="relative">
          <Button title="Appearance" onClick={() => setSettingsOpen(o => !o)} on={settingsOpen}><Settings2 size={15} /></Button>
          <Popover open={settingsOpen} onClose={closeSettings} className="right-0 top-9 w-[300px] space-y-3 p-4 text-[13px]">
            <div className="space-y-1.5"><div className="muted text-[11px] font-semibold uppercase tracking-wider">Theme</div>
              <Segmented<ThemeChoice> value={settings.theme} onChange={t => update({ theme: t })} options={[{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'paper', label: 'Paper' }, { value: 'ink', label: 'Ink' }]} />
            </div>
            <label className="block space-y-1"><div className="flex justify-between"><span>Font size</span><span className="muted">{settings.fontSize}px</span></div>
              <input type="range" min={11} max={26} value={settings.fontSize} onChange={e => update({ fontSize: +e.target.value })} className="w-full accent-[#E72E2E]" /></label>
            <label className="block space-y-1"><div className="flex justify-between"><span>Reading width</span><span className="muted">{settings.width}px</span></div>
              <input type="range" min={520} max={1400} step={20} value={settings.width} onChange={e => update({ width: +e.target.value })} className="w-full accent-[#E72E2E]" /></label>
            <label className="flex items-center justify-between"><span>Load remote images</span><input type="checkbox" checked={settings.allowRemoteImages} onChange={e => update({ allowRemoteImages: e.target.checked })} className="accent-[#E72E2E]" /></label>
            <div className="space-y-1.5 border-t pt-3 hairline"><div className="muted text-[11px] font-semibold uppercase tracking-wider">PDF export</div>
              <div className="flex items-center justify-between"><Segmented<PageSize> value={settings.pageSize} onChange={v => update({ pageSize: v })} options={[{ value: 'A4', label: 'A4' }, { value: 'Letter', label: 'Letter' }]} />
                <label className="flex items-center gap-2"><input type="checkbox" checked={settings.pageNumbers} onChange={e => update({ pageNumbers: e.target.checked })} className="accent-[#E72E2E]" />Page numbers</label></div>
            </div>
            {isTauri && <div className="border-t pt-3 hairline"><Button className="w-full justify-start" onClick={installCli}>Install “redline” command in PATH…</Button></div>}
          </Popover>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {settings.sidebar && (path || folder) && (
          <Sidebar key={folder ?? 'nofolder'} folder={folder} tree={tree} current={path} dirty={dirty} headings={headings} activeHeading={activeHeading} onOpen={p => openFile(p)} onJump={jumpTo} onCopySection={copySection} />
        )}
        <main className="relative min-w-0 flex-1">
          {searchOpen && (
            <div className="popover absolute right-4 top-3 z-30 flex items-center gap-1 p-1.5">
              <input ref={searchInput} autoFocus className="field w-56" placeholder="Find in document" value={query}
                onChange={e => { setQuery(e.target.value); setCurrent(0); }}
                onKeyDown={e => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); if (e.key === 'Escape') setSearchOpen(false); }} />
              <span className="muted w-16 text-center text-xs tabular-nums">{query ? (matches.length ? `${Math.min(current, matches.length - 1) + 1} of ${matches.length}` : 'No match') : ''}</span>
              <Button title="Previous (⇧↩)" onClick={() => step(-1)} disabled={!matches.length}><ChevronUp size={15} /></Button>
              <Button title="Next (↩)" onClick={() => step(1)} disabled={!matches.length}><ChevronDown size={15} /></Button>
              <Button title="Close (Esc)" onClick={() => setSearchOpen(false)}><X size={15} /></Button>
            </div>
          )}
          {mode === 'diff' && !diffBaseVersion && path && (
            <div className="muted absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-md border px-3 py-1 text-xs hairline" style={{ background: 'var(--rl-bg)' }}>
              {diffBase === 'pinned' ? 'No pinned snapshot yet — use the pin button.' : 'No earlier version yet this session. Changes appear here when the file is saved.'}
            </div>
          )}
          <div ref={scroller} className="h-full overflow-y-auto">
            {path ? (
              <div ref={wrapper} className="relative min-h-full" style={{ paddingRight: reviewMode && mode === 'read' ? 290 : 0 }}>
                <div ref={article} className="rl-doc" onClick={onArticleClick} onMouseUp={onArticleMouseUp} onCopy={onArticleCopy}
                  style={{ '--rl-font-size': `${settings.fontSize}px`, '--rl-width': `${settings.width}px` } as React.CSSProperties}
                  dangerouslySetInnerHTML={{ __html: html }} />
                {reviewMode && mode === 'read' && (
                  <NotesRail placed={placed} outdated={anchored.filter(a => a.outdated)} activeId={activeNote} composer={composer}
                    onSave={saveComposer} onCancel={() => setComposer(null)} onSelect={selectNote}
                    onDelete={id => saveNotes(notes.filter(n => n.id !== id))}
                    onEdit={(id, c) => saveNotes(notes.map(n => (n.id === id ? { ...n, comment: c } : n)))} />
                )}
                {selBtn && (
                  <Button accent className="absolute z-20 shadow-md" style={{ left: Math.max(8, selBtn.x - 90), top: Math.max(0, selBtn.y) }} onMouseDown={e => e.preventDefault()} onClick={startComment}>
                    <MessageSquarePlus size={14} /> Comment
                  </Button>
                )}
              </div>
            ) : folder ? (
              <div className="muted grid h-full place-items-center text-sm">Choose a document from the sidebar.</div>
            ) : (
              <Welcome error={error} onOpen={() => commands.current['open-file']()} onOpenFolder={() => commands.current['open-folder']()} />
            )}
          </div>
        </main>
      </div>
      {dragging && <div className="drop-overlay">Drop a Markdown file or folder to open it</div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Welcome({ error, onOpen, onOpenFolder }: { error: string | null; onOpen: () => void; onOpenFolder: () => void }) {
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="max-w-md text-center">
        <h1 className="mb-4 flex justify-center"><Logo height={44} /></h1>
        <p className="muted mb-6 text-sm">A calm reader for the Markdown your agents write — and a clear view of what they changed.</p>
        <div className="welcome-box">
          <div className="flex justify-center gap-2">
            <Button accent onClick={onOpen} className="h-8 px-3"><FileText size={14} /> Open File…</Button>
            <Button onClick={onOpenFolder} className="h-8 px-3"><FolderOpen size={14} /> Open Folder…</Button>
          </div>
          <p className="muted mt-4 text-xs">or drop a .md file or a folder anywhere in this window</p>
          <p className="muted mt-1 text-xs"><code>redline plan.md</code> from a terminal</p>
        </div>
        {error && <p className="mt-4 text-xs" style={{ color: 'var(--rl-red)' }}>{error}</p>}
      </div>
    </div>
  );
}
