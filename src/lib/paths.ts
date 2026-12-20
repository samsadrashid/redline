// Minimal cross-platform path helpers (no Node in the webview).
export const sep = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');

export function dirname(p: string): string {
  const s = sep(p);
  const i = p.lastIndexOf(s);
  return i <= 0 ? s : p.slice(0, i);
}

export function basename(p: string): string {
  const s = sep(p);
  return p.slice(p.lastIndexOf(s) + 1);
}

/** Resolve `rel` against directory `base`, normalising `.` and `..`. */
export function resolvePath(base: string, rel: string): string {
  const s = sep(base);
  if (rel.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rel)) return rel;
  const parts = base.split(/[\\/]/);
  for (const seg of rel.split(/[\\/]/)) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join(s) || s;
}

export function isRemote(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^file:/i.test(url);
}

export function isMarkdownPath(p: string): boolean {
  return /\.(md|markdown|mdown|mkd)$/i.test(p);
}
