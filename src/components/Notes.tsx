import { useLayoutEffect, useRef, useState } from 'react';
import { kbd } from '@/lib/platform';
import { Trash2, Pencil } from 'lucide-react';
import type { Anchored } from '@/lib/notes';
import { Button } from './ui';

export interface PlacedNote { a: Anchored; y: number }

/** Margin rail of review notes, each card placed beside its anchor without overlapping. */
export function NotesRail(props: {
  placed: PlacedNote[];
  outdated: Anchored[];
  activeId: string | null;
  composer: { y: number; quote: string } | null;
  onSave: (comment: string) => void;
  onCancel: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string, comment: string) => void;
}) {
  const refs = useRef(new Map<string, HTMLDivElement>());
  const [tops, setTops] = useState<Record<string, number>>({});
  const order = props.placed.map(p => p.a.note.id).join(',');

  // Resolve overlaps: walk cards top-down and push each below the previous one.
  useLayoutEffect(() => {
    const next: Record<string, number> = {};
    let floor = 0;
    for (const p of props.placed) {
      const h = refs.current.get(p.a.note.id)?.offsetHeight ?? 60;
      const top = Math.max(p.y, floor);
      next[p.a.note.id] = top;
      floor = top + h + 8;
    }
    setTops(next);
  }, [order, props.placed]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="absolute right-0 top-0 w-[290px]" style={{ height: '100%' }}>
      {props.outdated.length > 0 && (
        <div className="mx-3 mt-3 space-y-2">
          <div className="muted text-[11px] font-semibold uppercase tracking-wider">Outdated ({props.outdated.length})</div>
          {props.outdated.map(a => (
            <Card key={a.note.id} a={a} active={false} onSelect={() => {}} onDelete={() => props.onDelete(a.note.id)} onEdit={c => props.onEdit(a.note.id, c)} style={{ position: 'relative', left: 0, right: 0 }} />
          ))}
        </div>
      )}
      {props.placed.map(p => (
        <Card key={p.a.note.id} a={p.a} active={props.activeId === p.a.note.id}
          cardRef={el => { if (el) refs.current.set(p.a.note.id, el); else refs.current.delete(p.a.note.id); }}
          style={{ top: tops[p.a.note.id] ?? p.y }}
          onSelect={() => props.onSelect(p.a.note.id)} onDelete={() => props.onDelete(p.a.note.id)} onEdit={c => props.onEdit(p.a.note.id, c)} />
      ))}
      {props.composer && <Composer y={props.composer.y} quote={props.composer.quote} onSave={props.onSave} onCancel={props.onCancel} />}
    </div>
  );
}

function Card({ a, active, style, cardRef, onSelect, onDelete, onEdit }: { a: Anchored; active: boolean; style: React.CSSProperties; cardRef?: (el: HTMLDivElement | null) => void; onSelect: () => void; onDelete: () => void; onEdit: (c: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(a.note.comment);
  return (
    <div ref={cardRef} className="note-card" data-outdated={a.outdated} data-active={active} style={style} onClick={onSelect}>
      <div className="muted mb-1 line-clamp-2 text-[11.5px] italic">“{a.note.quote.trim()}”</div>
      {editing ? (
        <div onClick={e => e.stopPropagation()}>
          <textarea className="field w-full" rows={3} value={text} autoFocus onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { onEdit(text); setEditing(false); } if (e.key === 'Escape') setEditing(false); }} />
          <div className="mt-1 flex justify-end gap-1"><Button onClick={() => setEditing(false)}>Cancel</Button><Button accent onClick={() => { onEdit(text); setEditing(false); }}>Save</Button></div>
        </div>
      ) : (
        <div className="whitespace-pre-wrap">{a.note.comment}</div>
      )}
      <div className="mt-1 flex items-center justify-between">
        <span className="muted text-[10.5px]">{a.outdated ? 'outdated · text changed' : a.note.heading || ' '}</span>
        {!editing && (
          <span className="flex gap-0.5" onClick={e => e.stopPropagation()}>
            <button className="tb-btn h-6 min-w-6" title="Edit" onClick={() => setEditing(true)}><Pencil size={11} /></button>
            <button className="tb-btn h-6 min-w-6" title="Delete" onClick={onDelete}><Trash2 size={11} /></button>
          </span>
        )}
      </div>
    </div>
  );
}

function Composer({ y, quote, onSave, onCancel }: { y: number; quote: string; onSave: (c: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  return (
    <div className="note-card z-10" style={{ top: y, boxShadow: '0 8px 24px rgba(0,0,0,.18)' }}>
      <div className="muted mb-1 line-clamp-2 text-[11.5px] italic">“{quote.trim()}”</div>
      <textarea className="field w-full" rows={3} autoFocus placeholder={`Add a review note… (${kbd('⌘↩')} to save)`} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) onSave(text); if (e.key === 'Escape') onCancel(); }} />
      <div className="mt-1 flex justify-end gap-1"><Button onClick={onCancel}>Cancel</Button><Button accent disabled={!text.trim()} onClick={() => onSave(text)}>Comment</Button></div>
    </div>
  );
}
