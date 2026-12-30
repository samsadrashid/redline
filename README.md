# Redline

**A free, fast, offline Markdown reader for reviewing AI-written docs.**

Agents like Claude Code and Cursor constantly write and rewrite plans, specs, PRDs and READMEs. Redline makes those files pleasant to read and, above all, shows you exactly what changed each time an agent saves one.

Your editor or agent writes. Redline displays, organises and helps you review. It never modifies your Markdown files.

- Free forever: no accounts, no servers, no paid APIs, no telemetry.
- Offline: no network calls at runtime. Remote images stay blocked unless you allow them.
- Safe: untrusted Markdown is sanitised; raw `<script>`, event handlers and `javascript:` links are stripped.

![Redline reading a document](docs/screenshots/reader.png)

## Features

### Reading (MVP)
- Open `.md` / `.markdown` files via **File › Open**, drag and drop, or as the default app for Markdown (file associations).
- GitHub-flavoured Markdown: tables, task lists (display only), strikethrough, footnotes and autolinks.
- Code blocks highlighted with Shiki (light and dark), with a copy button.
- Mermaid diagrams rendered inline, with a clear error box when a diagram fails.
- Math with KaTeX, inline `$…$` and block `$$…$$`.
- Local images resolved relative to the file.
- YAML front matter shown as a tidy header card.
- Live reload that keeps your scroll position.
- Outline sidebar: click to jump, the current section is highlighted.
- Find in document (⌘F) with a match count and next/previous.
- Themes: Light, Dark, Auto (follows the system), plus two reading themes, **Paper** (warm, serif) and **Ink** (deep blue-black, serif). Adjustable font size and reading width.
- Paginated PDF export (⌘P): A4 or Letter pages, optional page numbers, and code blocks, images and diagrams kept whole where possible. On macOS it saves straight to a file; elsewhere it opens the print dialog.

### See what changed (V1)
- **Change highlights**: when a file changes on disk, the blocks that were added or edited flash with a red tint and keep a red bar in the margin. Removed content is marked with a dashed red line.
- **Diff view** (⌘D): a rendered diff showing added, removed and changed blocks since the last reload, since the file was opened, or since a pinned snapshot. Redline keeps a short in-memory history of versions for each file during the session.
- **Change navigation**: next/previous change buttons, ⌘] / ⌘[ (or `n` / `p`), and a change count.
- **Project folder mode**: open a folder to see every Markdown file in a tree. Common docs (README, PRD, SPEC, PLAN, ARCHITECTURE, CHANGELOG, TASKS, CLAUDE.md, AGENTS.md) are pinned to the top. A red dot marks files that changed since you last viewed them.
- Relative links between `.md` files open inside Redline, with back and forward.
- `redline` command: `redline plan.md` or `redline ./docs` opens the file or folder.

![Change highlights and diff view](docs/screenshots/changes.png)

### Review and share (V1.1)
- **Review mode** (⌘⇧R): select text and add a comment in the margin. Notes are stored in Redline's app data folder, keyed by file path, never in the `.md` file. They survive reloads and restarts, follow their text when the file changes, and are listed as *outdated* when their text is gone.
- **Copy as prompt**: copies all notes for the file as structured Markdown feedback for an AI agent (file name, then each note with its quoted text, heading and comment). **Copy as PR comment** produces a GitHub-ready checklist.
- **Rich copy**: copying a selection, or a whole section from the outline, gives formatted rich text that pastes cleanly into Slack, Notion, Google Docs and email.
- **Open in editor** (⌘E): opens the file in VS Code, Cursor, Zed or your text editor. Save there and Redline reloads.
- **Word export** (⌘⇧W): a `.docx` with headings, lists, tables, highlighted code, links and front matter. Diagrams and images are embedded as pictures; math is written as its TeX source.
- **Standalone HTML export** (⌘⇧E): one self-contained `.html` file with styles, highlighted code, rendered diagrams, math (as MathML) and images inlined. It has a strict Content Security Policy, so it opens offline and makes no requests.

![Review notes in the margin](docs/screenshots/review.png)

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Open file / folder | ⌘O / ⌘⇧O |
| Find | ⌘F |
| Diff view | ⌘D |
| Next / previous change | ⌘] / ⌘[ (or `n` / `p`) |
| Review mode | ⌘⇧R |
| Back / forward | ⌘⌥← / ⌘⌥→ |
| Toggle sidebar | ⌘\ |
| Text size | ⌘= / ⌘- |
| Open in editor | ⌘E |
| Export PDF / Word / HTML | ⌘P / ⌘⇧W / ⌘⇧E |

## Install the `redline` command

In the app, choose **Redline › Install 'redline' Command in PATH…** (also in the Appearance popover). Redline writes a small shell script to `/usr/local/bin/redline`, or to `~/.local/bin/redline` if `/usr/local/bin` isn't writable. In the second case, make sure `~/.local/bin` is on your `PATH`.

Then:

```bash
redline plan.md
```

```bash
redline ./docs
```

On macOS the command runs `open -a Redline <path>`, so Redline must be installed (for example in `/Applications`). The script is in [`src-tauri/cli/redline`](src-tauri/cli/redline).

## Build from source

Requirements: [Rust](https://rustup.rs) (stable), Node.js 20+ and [pnpm](https://pnpm.io). On macOS you also need the Xcode command-line tools. For Linux and Windows, see the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
```

```bash
pnpm tauri dev
```

```bash
pnpm tauri build
```

The bundle is written to `src-tauri/target/release/bundle/` (`.app` on macOS). For the macOS installer, run `pnpm dmg` (needs Google Chrome).

Other commands:

```bash
pnpm test
```

```bash
cd src-tauri && cargo test
```

`pnpm dev` runs the UI alone in a browser at `http://localhost:1420`. A development-only, read-only file shim lets you open local files with `?open=/absolute/path`. It is never part of a build.

## Try it

`samples/project/` has a kitchen-sink README with every supported element and a long PLAN.md for PDF testing. To watch change highlights, open the folder and run the agent simulator against a copy:

```bash
scripts/agent-sim.sh /path/to/copy/README.md 6 2
```

## Project layout

```
src/                 React + TypeScript UI
  lib/markdown.ts    unified/remark/rehype pipeline, sanitising, Shiki, image/link handling
  lib/diff.ts        block-level diff between versions
  lib/compose.ts     read-mode highlights and the rendered diff view
  lib/notes.ts       note anchoring, Copy as prompt / PR comment
  lib/export.ts      PDF pagination and standalone HTML
  lib/docx.ts        Word (.docx) export
  lib/dom.ts         text index, search highlights, Mermaid, rich copy
src-tauri/           Rust backend: read-only file access, notify watcher, sidecar notes, CLI install
assets/logo/         logo SVGs from the Figma "Redline logo" frame (icons, lockups, macOS app icon)
```

To regenerate the app icons after a logo change: `pnpm tauri icon assets/logo/app-icon.svg`, then delete `src-tauri/icons/android` and `src-tauri/icons/ios`.

## Licence

Free to use. Add a licence file before publishing.
