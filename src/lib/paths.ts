// Minimal cross-platform path helpers (no Node in the webview).
// Handles POSIX paths and Windows paths (`C:\x`, `C:/x`, `\\server\share\x`).

const isWinAbs = (p: string) => /^[A-Za-z]:([\\/]|$)/.test(p) || p.startsWith('\\\\');

export const sep = (p: string) => (isWinAbs(p) || (p.includes('\\') && !p.includes('/')) ? '\\' : '/');

/** Root of an absolute path: `/`, `C:\`, `\\server\share\`, or '' for relative paths. */
function root(p: string): string {
  const unc = /^\\\\[^\\/]+[\\/][^\\/]+[\\/]?/.exec(p);
  if (unc) return unc[0].replace(/[\\/]?$/, '\\');
  const drive = /^[A-Za-z]:[\\/]?/.exec(p);
  if (drive) return drive[0].slice(0, 2) + '\\';
  return p.startsWith('/') ? '/' : '';
}

/** Drop trailing separators, but never turn a root (`/`, `C:\`) into something else. */
export function trimTrailingSep(p: string): string {
  const r = root(p);
  if (r && p.length <= r.length) return r;
  return p.replace(/[\\/]+$/, '') || p;
}

export function dirname(p: string): string {
  const t = trimTrailingSep(p);
  const r = root(t);
  const i = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'));
  if (i < r.length) return r || sep(p);
  return t.slice(0, i);
}

export function basename(p: string): string {
  const t = trimTrailingSep(p);
  return t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1);
}

/** Resolve `rel` against directory `base`, normalising `.` and `..`. */
export function resolvePath(base: string, rel: string): string {
  if (rel.startsWith('/') || isWinAbs(rel)) return rel;
  const s = sep(base);
  const r = root(base);
  const parts = base.slice(r.length).split(/[\\/]/).filter(Boolean);
  for (const seg of rel.split(/[\\/]/)) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  const head = r ? (s === '\\' ? r : r.replace(/\\/g, '/')) : '';
  return head + parts.join(s) || s;
}

/** True when `p` is strictly inside folder `dir` (either separator; case-insensitive on Windows). */
export function inside(p: string, dir: string | null): boolean {
  if (!dir) return false;
  const win = sep(dir) === '\\';
  const norm = (x: string) => (win ? x.replace(/\//g, '\\').toLowerCase() : x);
  const d = norm(trimTrailingSep(dir));
  const prefix = /[\\/]$/.test(d) ? d : d + (win ? '\\' : '/');
  const q = norm(p);
  return q.length > prefix.length && q.startsWith(prefix);
}

export function isRemote(url: string): boolean {
  // A Windows drive path like C:\x looks like a URL scheme; it is local.
  if (/^[A-Za-z]:[\\/]/.test(url)) return false;
  return /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^file:/i.test(url);
}

export function isMarkdownPath(p: string): boolean {
  return /\.(md|markdown|mdown|mkd)$/i.test(p);
}
