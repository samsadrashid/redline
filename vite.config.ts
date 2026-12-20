import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Dev-only shim so the UI can be exercised in a plain browser (no Tauri).
// Read-only: serves file text, folder trees and mtimes. Never part of a build.
function devFsShim(): Plugin {
  const md = (p: string) => ['.md', '.markdown', '.mdown', '.mkd'].includes(extname(p).toLowerCase());
  const walk = (dir: string, depth = 0): unknown[] =>
    depth > 8 ? [] : readdirSync(dir).filter(n => !n.startsWith('.') && n !== 'node_modules').sort().flatMap(name => {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) { const c = walk(p, depth + 1); return c.length ? [{ name, path: p, is_dir: true, children: c }] : []; }
      return md(p) ? [{ name, path: p, is_dir: false, children: [] }] : [];
    });
  return {
    name: 'redline-dev-fs', apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev', (req, res) => {
        const url = new URL(req.url ?? '', 'http://x');
        const p = url.searchParams.get('path') ?? '';
        try {
          if (url.pathname === '/read') { res.end(readFileSync(p, 'utf8')); return; }
          if (url.pathname === '/tree') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(walk(p))); return; }
          if (url.pathname === '/kind') { let k = 'missing'; try { k = statSync(p).isDirectory() ? 'dir' : 'file'; } catch { /* missing */ } res.end(k); return; }
          if (url.pathname === '/mtime') { res.end(String(statSync(p).mtimeMs)); return; }
          if (url.pathname === '/image') {
            const b = readFileSync(p); const ext = extname(p).slice(1).toLowerCase();
            const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
            res.end(`data:${mime};base64,${b.toString('base64')}`); return;
          }
        } catch (e) { res.statusCode = 404; res.end(String(e)); return; }
        res.statusCode = 404; res.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devFsShim()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'safari15', chunkSizeWarningLimit: 4000 },
  test: { environment: 'jsdom' },
} as never);
