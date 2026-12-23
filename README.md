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

On Windows and Linux use **Ctrl** for ⌘, **Alt** for ⌥ and **Shift** for ⇧ (for example Ctrl+Shift+R, Ctrl+Alt+←). The app's tooltips and menus show the right keys for each system.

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

Then `redline plan.md` or `redline ./docs` opens the file or folder (no argument opens the current folder).

**macOS:** choose **Redline › Install 'redline' Command in PATH…** (also in the Appearance popover). Redline writes a small shell script to `/usr/local/bin/redline`, or to `~/.local/bin/redline` if `/usr/local/bin` isn't writable; in that case make sure `~/.local/bin` is on your `PATH`. The command runs `open -a Redline <path>`, so Redline must be installed (for example in `/Applications`). The script is in [`src-tauri/cli/redline`](src-tauri/cli/redline).

**Linux:** choose **Help › Install 'redline' Command…**. Redline writes a shell script to `~/.local/bin/redline` that starts the installed Redline (the `.deb`/`.rpm` binary, or the AppImage file you ran it from) in the background. Most distributions put `~/.local/bin` on `PATH`; the app tells you if yours doesn't. If you move the AppImage, install the command again. With the `.deb`/`.rpm`, `/usr/bin/redline <path>` also works directly, but keeps the terminal busy until the window closes.

**Windows:** choose **Help › Install 'redline' Command…**. Redline writes `redline.cmd` to `%LOCALAPPDATA%\Microsoft\WindowsApps` (already on `PATH` for your user), or to `%LOCALAPPDATA%\Redline\bin` if that fails, in which case add that folder to your `PATH`. Open a new terminal, then `redline plan.md` works in Command Prompt and PowerShell. If you reinstall Redline somewhere else, install the command again.

## Build from source

Common requirements: [Rust](https://rustup.rs) (stable), Node.js 20+ and [pnpm](https://pnpm.io).

**macOS:** Xcode command-line tools (`xcode-select --install`).

**Windows 10/11:**
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the "Desktop development with C++" workload (MSVC + Windows SDK). Use the default `x86_64-pc-windows-msvc` Rust toolchain.
- WebView2 runtime: already on Windows 11 and up-to-date Windows 10. The installer embeds the WebView2 bootstrapper for machines that lack it (that step needs internet once, at install time; Redline itself never does).
- The `.msi` build needs the VBSCRIPT optional feature enabled (Settings › System › Optional features); the NSIS `.exe` installer doesn't.

**Linux (Debian/Ubuntu 22.04+):**

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Fedora: `sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel libxdo-devel` plus `sudo dnf group install "c-development"`. Arch: `sudo pacman -S webkit2gtk-4.1 base-devel curl wget file openssl appmenu-gtk-module libappindicator-gtk3 librsvg xdotool`. Building the `.rpm` on Debian/Ubuntu also needs `rpm`. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for other distributions.

Then, on any system:

```bash
pnpm install
```

```bash
pnpm tauri dev
```

```bash
pnpm tauri build
```

Bundles are written to `src-tauri/target/release/bundle/`:

| System | Output |
|---|---|
| macOS | `macos/Redline.app`, `dmg/Redline_<version>_<arch>.dmg` |
| Windows | `nsis/Redline_<version>_x64-setup.exe` (per-user install), `msi/Redline_<version>_x64_en-US.msi` |
| Linux | `deb/Redline_<version>_amd64.deb`, `rpm/Redline-<version>-1.x86_64.rpm`, `appimage/Redline_<version>_amd64.AppImage` |

To build one format only, pass `--bundles`, for example `pnpm tauri build --bundles nsis` or `pnpm tauri build --bundles deb,appimage`. All installers register Redline for `.md`, `.markdown`, `.mdown` and `.mkd` files (on Linux through the desktop file's `text/markdown` MIME type), so it appears in **Open with**.

Other commands:

```bash
pnpm test
```

```bash
cd src-tauri && cargo test
```

`pnpm dev` runs the UI alone in a browser at `http://localhost:1420`. A development-only, read-only file shim lets you open local files with `?open=/absolute/path`. It is never part of a build.

## Testing on Windows and Linux

Run through this list on each system with a release build (`pnpm tauri build`, then install the bundle). Use `samples/project/` as test data; on Windows also try a folder on a second drive (for example `D:\docs`) and a network share (`\\server\share\docs`) if you have one, and paths with spaces.

**Install and launch**
- [ ] Installer runs (Windows: NSIS `.exe` and `.msi`; Linux: `.deb`, `.rpm`, AppImage after `chmod +x`). Redline appears in the Start menu / app launcher with the red logo icon.
- [ ] Window title, taskbar/dock icon and the About box (**Help › About Redline**) show Redline and the right version.
- [ ] Uninstall removes the app (notes in the app data folder may stay).

**Opening files**
- [ ] **File › Open File…** (Ctrl+O) and **Open Folder…** (Ctrl+Shift+O) work.
- [ ] Drag a `.md` file, then a folder, onto the window; the drop overlay shows and the file/folder opens.
- [ ] Right-click a `.md` file › **Open with › Redline** opens it. Set Redline as the default app, then double-click a `.md` file: it opens.
- [ ] With Redline already open, open another file the same ways: it opens in the existing window (single instance) and the window comes to the front.
- [ ] Install the command (**Help › Install 'redline' Command…**), open a new terminal: `redline README.md`, `redline .\samples\project` (Windows) / `redline ./samples/project` (Linux), `redline` (current folder), and a relative path while Redline is already running.

**Reading**
- [ ] `samples/project/README.md`: tables, task lists, strikethrough, footnotes, autolinks, front-matter card, Shiki code with copy button, Mermaid, KaTeX inline and block all render.
- [ ] Local images relative to the file show; remote images are blocked until allowed in the Appearance popover.
- [ ] Relative `.md` links open in Redline; Back/Forward (Ctrl+Alt+←/→ and toolbar buttons) work; external links open in the default browser.
- [ ] Outline sidebar: click jumps, current section highlights; Ctrl+\ toggles the sidebar.
- [ ] Find (Ctrl+F) opens Redline's search bar, not the browser's; count and next/previous work.
- [ ] Themes Light/Dark/Auto/Sepia/Paper, text size (Ctrl+= / Ctrl+-), reading width. Scrollbars are slim and readable in dark themes. Fonts look native (Segoe UI on Windows, your system font on Linux), code uses a monospace font.

**Changes and folders**
- [ ] Edit the open file in another editor and save: it reloads in place, keeps scroll position, and changed blocks are tinted with the red margin bar. Also test an editor that saves via temp-file + rename (VS Code, vim).
- [ ] Diff view (Ctrl+D) against last reload / opened / pinned snapshot; next/previous change (Ctrl+] / Ctrl+[, `n` / `p`) and the change count.
- [ ] Folder mode: tree lists Markdown files (folders first, hidden folders and `node_modules` skipped), pinned common docs, changed dots appear when other files in the folder change, new files appear in the tree. Run `scripts/agent-sim.sh` (Linux, or Git Bash on Windows) against a copy of a file.
- [ ] Linux: a very large folder may hit the inotify watch limit (`fs.inotify.max_user_watches`); note whether live reload still works.

**Review and share**
- [ ] Review mode (Ctrl+Shift+R): select text, add a note (Ctrl+Enter saves), edit and delete. Close and reopen Redline: notes are still there. Change the noted text in the file: notes re-anchor or show as outdated. On Windows, open the same file once via the dialog and once via the command line: the same notes appear.
- [ ] Copy as prompt / Copy as PR comment paste sensibly into a text editor.
- [ ] Rich copy of a selection and of a section pastes with formatting into Word/LibreOffice and as plain text into Notepad/a terminal.
- [ ] **Export PDF** (Ctrl+P): the system print dialog opens; save as PDF (Windows: "Microsoft Print to PDF"; Linux: "Print to File"), check A4/Letter, page breaks and page numbers on a 5+ page document.
- [ ] **Export Standalone HTML** (Ctrl+Shift+E): the save dialog proposes the document's folder; the file opens offline in a browser with no network requests. Choosing a `.md` file name is refused.
- [ ] Redline never changes any `.md` file (check modified times).

**Menus and window**
- [ ] Menu bar: File (… Close Window Ctrl+W, Exit Ctrl+Q), Edit, View, Go, Window (Minimize, Toggle Full Screen F11), Help (Install command, About). Every shortcut fires its action exactly once (for example Ctrl+D toggles diff once, not twice).
- [ ] Tooltips and the Export menu show Ctrl/Shift/Alt labels, not ⌘ symbols.
- [ ] No network traffic at runtime (for example with Windows Resource Monitor or `nethogs`/`ss -tp` on Linux).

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
src-tauri/           Rust backend: read-only file access, notify watcher, sidecar notes, menus, CLI install
assets/logo/         logo SVGs from the Figma "Redline logo" frame (icons, lockups, macOS app icon)
```

To regenerate the app icons after a logo change: `pnpm tauri icon assets/logo/app-icon.svg`, then delete `src-tauri/icons/android` and `src-tauri/icons/ios`.

## Licence

Free to use. Add a licence file before publishing.
