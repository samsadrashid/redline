// Block-level diff between two rendered versions of a document.
import { diffArrays } from 'diff';
import type { Block } from './markdown';

export type DiffKind = 'same' | 'added' | 'removed' | 'changed';

export interface DiffEntry {
  kind: DiffKind;
  /** Block in the new version (absent for removed). */
  block?: Block;
  /** Block in the old version (for removed/changed). */
  old?: Block;
}

/**
 * Compare block lists by their source. A removal directly followed by an
 * addition is reported as `changed` (pairwise), the rest as added/removed.
 */
export function diffBlocks(oldBlocks: Block[], newBlocks: Block[]): DiffEntry[] {
  const parts = diffArrays(oldBlocks.map(b => b.key), newBlocks.map(b => b.key));
  const out: DiffEntry[] = [];
  let oi = 0, ni = 0;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const n = part.value.length;
    if (!part.added && !part.removed) {
      for (let k = 0; k < n; k++) out.push({ kind: 'same', block: newBlocks[ni++], old: oldBlocks[oi++] });
      continue;
    }
    if (part.removed && parts[p + 1]?.added) {
      const added = parts[p + 1].value.length;
      const pairs = Math.min(n, added);
      for (let k = 0; k < pairs; k++) out.push({ kind: 'changed', old: oldBlocks[oi++], block: newBlocks[ni++] });
      for (let k = pairs; k < n; k++) out.push({ kind: 'removed', old: oldBlocks[oi++] });
      for (let k = pairs; k < added; k++) out.push({ kind: 'added', block: newBlocks[ni++] });
      p++;
      continue;
    }
    if (part.removed) for (let k = 0; k < n; k++) out.push({ kind: 'removed', old: oldBlocks[oi++] });
    else for (let k = 0; k < n; k++) out.push({ kind: 'added', block: newBlocks[ni++] });
  }
  return out;
}

export function countChanges(entries: DiffEntry[]): number {
  // Count runs of consecutive non-same entries as one change each.
  let n = 0, inRun = false;
  for (const e of entries) {
    if (e.kind !== 'same') { if (!inRun) n++; inRun = true; } else inRun = false;
  }
  return n;
}
