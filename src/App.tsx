import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FileText, FolderOpen, PanelLeft, Printer, Search, Settings2, X } from 'lucide-react';
import { api, devPoll, isTauri, on, openExternal, pickFile } from '@/lib/api';
import { renderMarkdown, type Rendered } from '@/lib/markdown';
import { frontMatterHtml } from '@/lib/compose';
import { buildTextIndex, findAll, rangeFor, renderMermaid, scrollRangeIntoView, setHighlight, type TextIndex } from '@/lib/dom';
import { paginate, type PageSize } from '@/lib/export';
import { basename } from '@/lib/paths';
import { isDarkTheme, resolveTheme, useSettings, useSystemDark, type ThemeChoice } from '@/lib/settings';
import { Sidebar, type HeadingItem } from '@/components/Sidebar';
import { Button, Popover, Segmented } from '@/components/ui';

interface Doc { path: string; text: string; rendered: Rendered }

export default function App() {
  const [settings, update] = useSettings();
  const systemDark = useSystemDark();
  const theme = resolveTheme(settings.theme, systemDark);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLDivElement>(null);
  const savedScroll = useRef<{ path: string; top: number } | null>(null);
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;

  const notify = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast(t => (t === msg ? null : t)), 3500); }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  // ---------- loading ----------
  const render = useCallback((text: string, path: string) =>
    renderMarkdown(text, { filePath: path, allowRemoteImages: settings.allowRemoteImages, readImage: api.readImage }), [settings.allowRemoteImages]);

  const loadSeq = useRef(0);
  const loadFile = useCallback(async (path: string, reason: 'open' | 'reload') => {
    const seq = ++loadSeq.current;
    let text: string;
    try { text = await api.readText(path); } catch (e) {
      if (reason === 'reload') { notify(`${basename(path)} is missing or unreadable — showing the last version.`); return; }
      setError(String(e)); return;
    }
    const prev = docRef.current;
    if (reason === 'reload' && prev?.path === path && prev.text === text) return;
    const rendered = await render(text, path);
    if (seq !== loadSeq.current) return; // a newer load superseded this one
    if (reason === 'reload' && scroller.current) savedScroll.current = { path, top: scroller.current.scrollTop };
    else savedScroll.current = null;
    setError(null);
    setDoc({ path, text, rendered });
    document.title = `${basename(path)} — Redline`;
  }, [render, notify]);

  const openPath = useCallback(async (path: string) => {
    const kind = await api.pathKind(path);
    if (kind === 'missing') { notify(`Not found: ${path}`); return; }
    if (kind === 'dir') { notify('Folder mode arrives in V1.'); return; }
    const old = docRef.current?.path;
    if (old && old !== path) api.unwatch(old);
    await loadFile(path, 'open');
    api.watch(path);
  }, [loadFile, notify]);

  // re-render when remote image permission changes
  useEffect(() => { const d = docRef.current; if (d) render(d.text, d.path).then(r => setDoc({ ...d, rendered: r })); }, [render]);

  // live reload
  useEffect(() => {
    let un: (() => void) | undefined;
    on<string[]>('fs-change', paths => { const d = docRef.current; if (d && paths.includes(d.path)) setTimeout(() => loadFile(d.path, 'reload'), 60); }).then(f => (un = f));
    const stop = devPoll(() => (docRef.current ? [docRef.current.path] : []), paths => { const d = docRef.current; if (d && paths.includes(d.path)) loadFile(d.path, 'reload'); });
    return () => { un?.(); stop(); };
  }, [loadFile]);

  // initial / external open requests (file association, CLI, second instance)
  useEffect(() => {
    const drain = async () => { const ps = await api.takePendingOpen(); if (ps.length) openPath(ps[ps.length - 1]); };
    drain();
    let un: (() => void) | undefined;
    on('open-paths', drain).then(f => (un = f));
    const q = new URLSearchParams(location.search).get('open');
    if (!isTauri && q) openPath(q);
    return () => un?.();
  }, [openPath]);

  // drag and drop
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    import('@tauri-apps/api/webview').then(({ getCurrentWebview }) => getCurrentWebview().onDragDropEvent(ev => {
      const p = ev.payload;
      if (p.type === 'enter' || p.type === 'over') setDragging(true);
      else if (p.type === 'leave') setDragging(false);
      else if (p.type === 'drop') { setDragging(false); if (p.paths[0]) openPath(p.paths[0]); }
    })).then(f => (un = f));
    return () => un?.();
  }, [openPath]);

  // ---------- view html ----------
  const html = useMemo(() => {
    if (!doc) return '';
    return frontMatterHtml(doc.rendered.frontMatter, doc.rendered.frontMatterError) + doc.rendered.blocks.map(b => `<div class="rl-block">${b.html}</div>`).join('');
  }, [doc]);

  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  const [textIndex, setTextIndex] = useState<TextIndex | null>(null);

  useLayoutEffect(() => {
    const a = article.current, s = scroller.current;
    if (!a || !s) return;
    if (savedScroll.current && savedScroll.current.path === doc?.path) s.scrollTop = savedScroll.current.top;
    else s.scrollTop = 0;
    setHeadings(Array.from(a.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id]')).map(h => ({ id: h.id, text: h.textContent ?? '', level: Number(h.tagName[1]) })));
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
      let cur: string | null = null;
      for (const h of headings) {
        const el = document.getElementById(h.id);
        if (el && el.getBoundingClientRect().top <= top) cur = h.id; else if (el) break;
      }
      setActiveHeading(cur ?? headings[0]?.id ?? null);
    };
    f();
    s.addEventListener('scroll', f, { passive: true });
    return () => s.removeEventListener('scroll', f);
  }, [headings]);

  const jumpTo = (id: string) => {
    const el = document.getElementById(id) ?? document.getElementById('user-content-' + id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    const cur = ranges[i];
    setHighlight('rl-search-current', cur ? [cur] : []);
    if (cur && scroller.current) scrollRangeIntoView(cur, scroller.current);
  }, [matches, current, textIndex]);
  const openSearch = () => { setSearchOpen(true); setTimeout(() => searchInput.current?.select(), 0); };
  const step = (d: number) => matches.length && setCurrent(c => (c + d + matches.length) % matches.length);

  // ---------- exports ----------
  const exportPdf = async () => {
    if (!article.current || !doc) return;
    document.getElementById('rl-print-host')?.remove();
    const host = paginate(article.current, settings.pageSize as PageSize, settings.pageNumbers, settings.fontSize);
    window.addEventListener('afterprint', () => host.remove(), { once: true });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await api.print();
  };

  // ---------- commands ----------
  const commands = useRef<Record<string, () => void>>({});
  commands.current = {
    'open-file': async () => { const p = await pickFile(); if (p) openPath(p); },
    'export-pdf': exportPdf,
    find: openSearch,
    'toggle-sidebar': () => update({ sidebar: !settings.sidebar }),
    'zoom-in': () => update({ fontSize: Math.min(26, settings.fontSize + 1) }),
    'zoom-out': () => update({ fontSize: Math.max(11, settings.fontSize - 1) }),
  };
  useEffect(() => {
    let un: (() => void) | undefined;
    on<string>('menu', id => commands.current[id]?.()).then(f => (un = f));
    const keys: Record<string, string> = { o: 'open-file', p: 'export-pdf', f: 'find', '\\': 'toggle-sidebar', '=': 'zoom-in', '-': 'zoom-out' };
    const kd = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSearchOpen(false); return; }
      if (isTauri || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return; // Tauri: native menu accelerators
      const id = keys[e.key];
      if (id) { e.preventDefault(); commands.current[id]?.(); }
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
    else if (a.dataset.mdLink) openPath(a.dataset.mdLink);
    else if (href.startsWith('#')) jumpTo(decodeURIComponent(href.slice(1)));
  };

  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <div className="flex h-full flex-col">
      <header className="chrome flex h-11 flex-none items-center gap-1 border-b px-2" data-tauri-drag-region>
        <Button title="Toggle sidebar (⌘\)" onClick={() => commands.current['toggle-sidebar']()}><PanelLeft size={16} /></Button>
        <div className="mx-2 flex min-w-0 flex-1 items-center gap-2 text-[13px]" data-tauri-drag-region>
          <span className="truncate font-semibold" data-tauri-drag-region>{doc ? basename(doc.path) : 'Redline'}</span>
        </div>
        <Button title="Find (⌘F)" onClick={openSearch} disabled={!doc}><Search size={15} /></Button>
        <Button title="Export PDF (⌘P)" onClick={exportPdf} disabled={!doc}><Printer size={15} /></Button>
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
          </Popover>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {settings.sidebar && doc && (
          <Sidebar folder={null} tree={[]} current={doc.path} dirty={new Set()} headings={headings} activeHeading={activeHeading} onOpen={openPath} onJump={jumpTo} onCopySection={() => {}} />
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
          <div ref={scroller} className="h-full overflow-y-auto">
            {doc ? (
              <div ref={article} className="rl-doc" onClick={onArticleClick}
                style={{ '--rl-font-size': `${settings.fontSize}px`, '--rl-width': `${settings.width}px` } as React.CSSProperties}
                dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
              <Welcome error={error} onOpen={() => commands.current['open-file']()} />
            )}
          </div>
        </main>
      </div>
      {dragging && <div className="drop-overlay">Drop a Markdown file to open it</div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Welcome({ error, onOpen }: { error: string | null; onOpen: () => void }) {
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="max-w-md text-center">
        <svg width="64" height="64" viewBox="0 0 64 64" className="mx-auto mb-5" aria-hidden>
          <rect x="12" y="6" width="40" height="52" rx="6" fill="var(--rl-subtle)" stroke="var(--rl-border)" />
          {[16, 24, 40, 48].map(y => <rect key={y} x="19" y={y} width={y % 16 ? 22 : 26} height="3" rx="1.5" fill="var(--rl-border)" />)}
          <rect x="17" y="30" width="30" height="7" rx="2" fill="rgba(231,46,46,.16)" />
          <rect x="19" y="32" width="24" height="3" rx="1.5" fill="#E72E2E" />
          <rect x="8" y="30" width="3" height="7" rx="1.5" fill="#E72E2E" />
        </svg>
        <h1 className="mb-1 text-xl font-semibold">Redline</h1>
        <p className="muted mb-6 text-sm">A calm reader for the Markdown your agents write — and a clear view of what they changed.</p>
        <div className="flex justify-center gap-2">
          <Button accent onClick={onOpen} className="h-8 px-3"><FileText size={14} /> Open File…</Button>
          <Button disabled className="h-8 px-3" title="Arrives in V1"><FolderOpen size={14} /> Open Folder…</Button>
        </div>
        <p className="muted mt-4 text-xs">or drop a .md file anywhere in this window</p>
        {error && <p className="mt-4 text-xs" style={{ color: 'var(--rl-red)' }}>{error}</p>}
      </div>
    </div>
  );
}
