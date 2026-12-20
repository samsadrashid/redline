# Redline — Plan

Free, offline Markdown reader for reviewing AI-written docs. Displays, never edits.

## Milestone 1 — MVP: a great reader
- [x] Open .md/.markdown via File > Open, drag & drop, file association
- [x] GFM: tables, task lists (display only), strikethrough, footnotes, autolinks
- [x] Shiki code highlighting + copy button
- [x] Mermaid inline, clear error box on failure
- [x] KaTeX inline `$..$` and block `$$..$$`
- [x] Local images relative to file; remote images blocked unless allowed
- [x] YAML front matter as header card
- [x] Live reload keeping scroll position
- [x] Outline sidebar, click to jump, current section highlight
- [x] ⌘F search with count, next/prev
- [x] Themes: Light, Dark, Auto, Sepia, Paper; font size, reading width
- [x] Paginated PDF export (A4/Letter, page breaks, optional page numbers)
- [x] Checklist: sample file with every element, external edit reload, 5+ page PDF

## Milestone 2 — V1: see what changed
- [ ] Change highlights on reload (added/edited tinted + red margin bar, removed marker, fade)
- [ ] Rendered diff view vs last reload / opened / pinned snapshot; in-memory history
- [ ] Next/prev change buttons + shortcuts + count
- [ ] Folder mode: tree, pinned common docs, watcher, changed dots
- [ ] Relative .md links open in Redline, back/forward
- [ ] `redline` CLI + menu item to install into PATH
- [ ] Checklist: script rewrites doc repeatedly; verify highlights, diff, nav, dots; CLI open

## Milestone 3 — V1.1: review and share
- [ ] Review mode: select text → margin note; sidecar store in app data; re-anchor; outdated
- [ ] Copy as prompt / Copy as PR comment
- [ ] Rich copy of selection or section
- [ ] Standalone self-contained HTML export
- [ ] Checklist: notes re-anchor, prompt output reads well, rich paste, offline HTML
