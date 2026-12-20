// Review notes: stored in a sidecar store (never in the .md file) and
// re-anchored to their quoted text whenever the document changes.

export interface Note {
  id: string;
  quote: string;
  /** Up to 32 chars of text before/after the quote, to disambiguate repeats. */
  prefix: string;
  suffix: string;
  heading: string;
  comment: string;
  createdAt: number;
  /** Character offset of the quote in the document's plain text when created. */
  offset: number;
}

export interface Anchored {
  note: Note;
  /** Offset in current text, or -1 when the quote can no longer be found. */
  start: number;
  outdated: boolean;
}

const norm = (s: string) => s.replace(/\s+/g, ' ');

/** Find the best occurrence of note.quote in text, scored by prefix/suffix match and proximity. */
export function anchorNote(text: string, note: Note): Anchored {
  const q = note.quote;
  if (!q) return { note, start: -1, outdated: true };
  const hits: number[] = [];
  for (let i = text.indexOf(q); i !== -1; i = text.indexOf(q, i + 1)) hits.push(i);
  if (!hits.length) {
    // Whitespace-insensitive fallback (re-wrapped paragraphs).
    const nt = norm(text), nq = norm(q);
    if (nq.trim() && nt.includes(nq)) {
      // map approximate offset back by searching first word sequence
      const first = q.trim().split(/\s+/).slice(0, 3).join(' ');
      const i = text.indexOf(first);
      if (i !== -1) return { note, start: i, outdated: false };
    }
    return { note, start: -1, outdated: true };
  }
  const score = (i: number) => {
    let s = 0;
    const before = text.slice(Math.max(0, i - note.prefix.length), i);
    const after = text.slice(i + q.length, i + q.length + note.suffix.length);
    for (let k = 1; k <= Math.min(before.length, note.prefix.length); k++) { if (before[before.length - k] === note.prefix[note.prefix.length - k]) s++; else break; }
    for (let k = 0; k < Math.min(after.length, note.suffix.length); k++) { if (after[k] === note.suffix[k]) s++; else break; }
    return s * 1000 - Math.abs(i - note.offset) / 1000;
  };
  hits.sort((a, b) => score(b) - score(a));
  return { note, start: hits[0], outdated: false };
}

export function newNote(text: string, start: number, end: number, heading: string, comment: string): Note {
  return {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - 32), start),
    suffix: text.slice(end, end + 32),
    heading,
    comment,
    createdAt: Date.now(),
    offset: start,
  };
}

const quoteBlock = (s: string) => s.trim().split('\n').map(l => `> ${l}`).join('\n');

/** Structured Markdown feedback for an AI agent. */
export function notesAsPrompt(fileName: string, anchored: Anchored[]): string {
  const live = anchored.filter(a => !a.outdated).sort((a, b) => a.start - b.start);
  const old = anchored.filter(a => a.outdated);
  const lines: string[] = [
    `# Review feedback for \`${fileName}\``,
    '',
    `Please revise \`${fileName}\` to address the ${anchored.length} review note${anchored.length === 1 ? '' : 's'} below. Each note quotes the exact text it refers to and the section it is in.`,
    '',
  ];
  live.forEach((a, i) => {
    lines.push(`## ${i + 1}. ${a.note.heading ? `In "${a.note.heading}"` : 'Note'}`, '', quoteBlock(a.note.quote), '', a.note.comment.trim(), '');
  });
  if (old.length) {
    lines.push('## Notes on text that has since changed', '');
    old.forEach(a => lines.push(`- On "${a.note.quote.trim().slice(0, 120)}"${a.note.heading ? ` (was in "${a.note.heading}")` : ''}: ${a.note.comment.trim()}`));
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/** A single review comment, formatted for a GitHub pull request. */
export function notesAsPrComment(fileName: string, anchored: Anchored[]): string {
  const live = anchored.filter(a => !a.outdated).sort((a, b) => a.start - b.start);
  const lines = [`### Review of \`${fileName}\``, ''];
  for (const a of [...live, ...anchored.filter(x => x.outdated)]) {
    const where = a.note.heading ? ` _(${a.note.heading})_` : '';
    lines.push(`- [ ] ${quoteInline(a.note.quote)}${where}${a.outdated ? ' — _outdated_' : ''}`, `  ${a.note.comment.trim().replace(/\n/g, '\n  ')}`);
  }
  return lines.join('\n') + '\n';
}

function quoteInline(q: string) {
  const t = q.trim().replace(/\s+/g, ' ');
  return `**“${t.length > 140 ? t.slice(0, 137) + '…' : t}”**`;
}
