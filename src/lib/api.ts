// Thin bridge to the Rust backend. In a plain browser (dev only) it falls back
// to a read-only Vite middleware so the UI can be tested without Tauri.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface TreeEntry {
  name: string;
  path: string;
  is_dir: boolean;
  children: TreeEntry[];
}

async function dev(path: string, what: string): Promise<string> {
  const r = await fetch(`/__dev/${what}?path=${encodeURIComponent(path)}`);
  if (!r.ok) throw new Error(await r.text());
  return r.text();
}

export const api = {
  readText: (path: string) => (isTauri ? invoke<string>('read_text', { path }) : dev(path, 'read')),
  pathKind: (path: string) => (isTauri ? invoke<string>('path_kind', { path }) : dev(path, 'kind')),
  readImage: (path: string) => (isTauri ? invoke<string>('read_image_data_url', { path }) : dev(path, 'image')),
  listTree: async (path: string): Promise<TreeEntry[]> =>
    isTauri ? invoke('list_markdown_tree', { path }) : JSON.parse(await dev(path, 'tree')),
  watch: (path: string) => (isTauri ? invoke('watch', { path }) : Promise.resolve()),
  unwatch: (path: string) => (isTauri ? invoke('unwatch', { path }) : Promise.resolve()),
  loadNotes: async (docPath: string): Promise<unknown> => {
    if (isTauri) return JSON.parse(await invoke<string>('load_notes', { docPath }));
    const v = localStorage.getItem('rl-dev-notes:' + docPath);
    return v ? JSON.parse(v) : null;
  },
  saveNotes: (docPath: string, data: unknown) => {
    const json = JSON.stringify(data);
    if (isTauri) return invoke('save_notes', { docPath, json });
    localStorage.setItem('rl-dev-notes:' + docPath, json);
    return Promise.resolve();
  },
  writeExport: (path: string, contents: string) => invoke('write_export', { path, contents }),
  writeExportBytes: (path: string, base64Data: string) => invoke('write_export_bytes', { path, base64Data }),
  takePendingOpen: () => (isTauri ? invoke<string[]>('take_pending_open') : Promise.resolve([] as string[])),
  savePdf: (path: string, pageWMm: number, pageHMm: number) => invoke('save_pdf', { path, pageWMm, pageHMm }),
  fileSize: (path: string) => invoke<number>('file_size', { path }),
  print: () => (isTauri ? invoke('print_page') : Promise.resolve(window.print())),
  installCli: () => invoke<string>('install_cli'),
  openInEditor: (path: string) => invoke<string>('open_in_editor', { path }),
};

/** Subscribe to backend events. Dev fallback polls mtimes for fs-change. */
export async function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  if (isTauri) return listen<T>(event, e => cb(e.payload));
  return () => {};
}

/** Dev-only: poll a set of files for changes and report them like the Rust watcher would. */
export function devPoll(getPaths: () => string[], cb: (paths: string[]) => void): () => void {
  if (isTauri) return () => {};
  const seen = new Map<string, string>();
  const t = setInterval(async () => {
    const changed: string[] = [];
    for (const p of getPaths()) {
      try {
        const m = await dev(p, 'mtime');
        if (seen.has(p) && seen.get(p) !== m) changed.push(p);
        seen.set(p, m);
      } catch { /* ignore */ }
    }
    if (changed.length) cb(changed);
  }, 700);
  return () => clearInterval(t);
}

export async function pickFile(): Promise<string | null> {
  if (!isTauri) return prompt('Path to a Markdown file');
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ multiple: false, filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] }] });
  return typeof r === 'string' ? r : null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return prompt('Path to a folder');
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ directory: true, multiple: false });
  return typeof r === 'string' ? r : null;
}

export async function pickSavePath(defaultName: string, ext: string): Promise<string | null> {
  if (!isTauri) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
}

export async function openExternal(url: string) {
  if (!isTauri) { window.open(url, '_blank', 'noopener'); return; }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}
