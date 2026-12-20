import { useState } from 'react';
import { ChevronRight, FileText, Folder, Pin, Copy } from 'lucide-react';
import type { TreeEntry } from '@/lib/api';
import { basename } from '@/lib/paths';

export interface HeadingItem { id: string; text: string; level: number }

const PINNED = ['README', 'PRD', 'SPEC', 'PLAN', 'ARCHITECTURE', 'CHANGELOG', 'TASKS', 'CLAUDE', 'AGENTS'];

export function pinnedDocs(tree: TreeEntry[]): TreeEntry[] {
  const files = tree.filter(e => !e.is_dir);
  const rank = (e: TreeEntry) => PINNED.indexOf(e.name.replace(/\.[^.]+$/, '').toUpperCase());
  return files.filter(e => rank(e) >= 0).sort((a, b) => rank(a) - rank(b));
}

function Tree({ entries, current, dirty, onOpen, depth }: { entries: TreeEntry[]; current: string | null; dirty: Set<string>; onOpen: (p: string) => void; depth: number }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  return (
    <>
      {entries.map(e => e.is_dir ? (
        <div key={e.path}>
          <button className="side-item" style={{ paddingLeft: 8 + depth * 12 }} onClick={() => setClosed(s => { const n = new Set(s); n.has(e.path) ? n.delete(e.path) : n.add(e.path); return n; })}>
            <ChevronRight size={12} className="muted flex-none" style={{ transform: closed.has(e.path) ? '' : 'rotate(90deg)', transition: 'transform .1s' }} />
            <Folder size={13} className="muted flex-none" /> <span className="truncate">{e.name}</span>
            {hasDirty(e, dirty) && <span className="dot" />}
          </button>
          {!closed.has(e.path) && <Tree entries={e.children} current={current} dirty={dirty} onOpen={onOpen} depth={depth + 1} />}
        </div>
      ) : (
        <button key={e.path} className="side-item" data-active={e.path === current} style={{ paddingLeft: 20 + depth * 12 }} onClick={() => onOpen(e.path)} title={e.path}>
          <FileText size={13} className="muted flex-none" /> <span className="truncate">{e.name}</span>
          {dirty.has(e.path) && <span className="dot" title="Changed since you last viewed it" />}
        </button>
      ))}
    </>
  );
}

const hasDirty = (e: TreeEntry, dirty: Set<string>): boolean => e.is_dir ? e.children.some(c => hasDirty(c, dirty)) : dirty.has(e.path);

export function Sidebar(props: {
  folder: string | null;
  tree: TreeEntry[];
  current: string | null;
  dirty: Set<string>;
  headings: HeadingItem[];
  activeHeading: string | null;
  onOpen: (p: string) => void;
  onJump: (id: string) => void;
  onCopySection: (id: string) => void;
}) {
  const [tab, setTab] = useState<'files' | 'outline'>(props.folder ? 'files' : 'outline');
  const showTabs = !!props.folder;
  const pinned = pinnedDocs(props.tree);
  const minLevel = Math.min(...props.headings.map(h => h.level), 6);
  return (
    <aside className="chrome flex h-full w-[248px] flex-none flex-col border-r">
      {showTabs && (
        <div className="flex gap-1 px-2 pt-2">
          {(['files', 'outline'] as const).map(t => (
            <button key={t} className="side-item justify-center capitalize" data-active={tab === t} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {showTabs && tab === 'files' ? (
          <>
            <div className="muted truncate px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider" title={props.folder!}>{basename(props.folder!)}</div>
            {pinned.length > 0 && (
              <div className="mb-2 border-b pb-2 hairline">
                {pinned.map(e => (
                  <button key={'pin' + e.path} className="side-item" data-active={e.path === props.current} onClick={() => props.onOpen(e.path)}>
                    <Pin size={12} className="flex-none" style={{ color: 'var(--rl-red)' }} /> <span className="truncate">{e.name}</span>
                    {props.dirty.has(e.path) && <span className="dot" />}
                  </button>
                ))}
              </div>
            )}
            <Tree entries={props.tree} current={props.current} dirty={props.dirty} onOpen={props.onOpen} depth={0} />
            {!props.tree.length && <div className="muted px-2 text-xs">No Markdown files in this folder.</div>}
          </>
        ) : (
          <>
            {!props.headings.length && <div className="muted px-2 text-xs">No headings.</div>}
            {props.headings.map(h => (
              <div key={h.id} className="group relative">
                <button className="side-item outline-item pr-6" data-active={h.id === props.activeHeading} style={{ paddingLeft: 8 + (h.level - minLevel) * 12, fontWeight: h.level === minLevel ? 550 : undefined }} onClick={() => props.onJump(h.id)} title={h.text}>
                  <span className="truncate">{h.text}</span>
                </button>
                <button className="tb-btn copy-section absolute right-0 top-0 h-6 min-w-6" title="Copy section as rich text" onClick={() => props.onCopySection(h.id)}>
                  <Copy size={11} />
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
