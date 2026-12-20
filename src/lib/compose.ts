// Turns diff entries into the HTML shown in the reader (read mode with change
// highlights) or in the rendered diff view.
import type { DiffEntry } from './diff';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function fmValue(v: unknown): string {
  if (Array.isArray(v)) return v.map(x => `<span class="rl-chip">${esc(typeof x === 'object' ? JSON.stringify(x) : String(x))}</span>`).join('');
  if (v instanceof Date) return esc(v.toISOString().slice(0, 10));
  if (v && typeof v === 'object') return `<code>${esc(JSON.stringify(v))}</code>`;
  return esc(String(v ?? ''));
}

export function frontMatterHtml(fm: Record<string, unknown> | null, error?: string): string {
  if (error) return `<div class="rl-block"><div class="rl-error"><strong>Front matter could not be parsed</strong><pre>${esc(error)}</pre></div></div>`;
  if (!fm || !Object.keys(fm).length) return '';
  const rows = Object.entries(fm).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${fmValue(v)}</dd>`).join('');
  return `<div class="rl-block"><div class="rl-fm"><div class="rl-fm-title">Front matter</div><dl>${rows}</dl></div></div>`;
}

/** Read mode: current version, with changed blocks flagged and removals marked. */
export function composeRead(entries: DiffEntry[], flash: boolean): string {
  let out = '', chg = 0, inRun = false, removed = 0;
  const flushRemoved = (runStart: boolean) => {
    if (!removed) return;
    out += `<div class="rl-removed-marker" data-noanchor="true" ${runStart ? `data-chg="${chg++}"` : ''} data-label="${removed} block${removed > 1 ? 's' : ''} removed"></div>`;
    removed = 0;
  };
  let pendingRunStart = false;
  for (const e of entries) {
    if (e.kind === 'same') {
      flushRemoved(pendingRunStart);
      pendingRunStart = false;
      inRun = false;
      out += `<div class="rl-block">${e.block!.html}</div>`;
      continue;
    }
    const start = !inRun;
    inRun = true;
    if (e.kind === 'removed') {
      if (start) pendingRunStart = true;
      removed++;
      continue;
    }
    const isStart = start || pendingRunStart;
    flushRemoved(false);
    pendingRunStart = false;
    out += `<div class="rl-block rl-change${flash ? ' rl-flash' : ''}"${isStart ? ` data-chg="${chg++}"` : ''}>${e.block!.html}</div>`;
  }
  flushRemoved(pendingRunStart);
  return out;
}

/** Diff view: removed blocks struck through, added/changed blocks tinted. */
export function composeDiff(entries: DiffEntry[]): string {
  let out = '', chg = 0, inRun = false;
  for (const e of entries) {
    if (e.kind === 'same') { inRun = false; out += `<div class="rl-block">${e.block!.html}</div>`; continue; }
    const mark = inRun ? '' : ` data-chg="${chg++}"`;
    inRun = true;
    if (e.kind === 'removed' || e.kind === 'changed') out += `<div class="rl-block rl-diff-removed"${mark} data-noanchor="true">${e.old!.html}</div>`;
    if (e.kind === 'added' || e.kind === 'changed') out += `<div class="rl-block rl-diff-added"${e.kind === 'added' ? mark : ''}>${e.block!.html}</div>`;
  }
  return out;
}
