# Redline — agent notes

## Stack
- Tauri 2 (Rust) + React + TypeScript (Vite)
- Tailwind CSS v4 + shadcn/ui-style components (`src/components/ui`)
- unified / remark / rehype (GFM, front matter, math), rehype-sanitize
- Shiki (code), Mermaid (diagrams), KaTeX (math)
- Rust `notify` file watcher for live reload; `diff` (jsdiff) for block diffs

## Hard rules
1. Never write to the user's .md files. Review notes live in the app data dir (sidecar store).
2. No network calls at runtime. No backend, sign-in, analytics or telemetry.
3. Mac first, cross-platform code. macOS-only APIs only behind a platform check.
4. Render untrusted Markdown safely: sanitise HTML, no remote scripts, no remote images unless the user allows.
5. After each milestone: run the app, check the milestone checklist, fix failures, then git commit. Never start the next milestone on a broken build.

## Commands
- `pnpm install`
- `pnpm tauri dev` — run app
- `pnpm build` — typecheck + build frontend
- `pnpm test` — vitest unit tests
- `pnpm tauri build` — bundle the app
- `pnpm dmg` — app + macOS installer (`scripts/dmg/`: copies from the `mac-dmg` skill, only `brand.env` is ours)
