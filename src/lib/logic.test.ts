import { describe, it, expect } from 'vitest';
import { diffBlocks, countChanges } from './diff';
import { anchorNote, newNote, notesAsPrompt } from './notes';
import { basename, dirname, inside, isRemote, resolvePath, sep, trimTrailingSep } from './paths';
import { kbdFor } from './platform';
import { renderMarkdown, splitFrontMatter } from './markdown';

const b = (k: string) => ({ key: k, html: `<p>${k}</p>`, text: k });

describe('diffBlocks', () => {
  it('detects added, removed and changed blocks', () => {
    const d = diffBlocks([b('a'), b('b'), b('c'), b('d')], [b('a'), b('B'), b('c'), b('e'), b('f')]);
    expect(d.map(e => e.kind)).toEqual(['same', 'changed', 'same', 'changed', 'added']);
    expect(countChanges(d)).toBe(2);
  });
  it('reports pure removals', () => {
    const d = diffBlocks([b('a'), b('b'), b('c')], [b('a'), b('c')]);
    expect(d.map(e => e.kind)).toEqual(['same', 'removed', 'same']);
  });
});

describe('notes anchoring', () => {
  const text = 'Intro. The cache is fast. Later: the cache is fast again.';
  it('re-anchors after text moves', () => {
    const n = newNote(text, text.lastIndexOf('cache is fast'), text.lastIndexOf('cache is fast') + 13, 'H', 'why?');
    const moved = 'New preface here. ' + text;
    const a = anchorNote(moved, n);
    expect(a.outdated).toBe(false);
    expect(a.start).toBe(moved.lastIndexOf('cache is fast'));
  });
  it('marks note outdated when its text is gone', () => {
    const n = newNote(text, 7, 24, '', 'x');
    expect(anchorNote('Totally different', n).outdated).toBe(true);
  });
  it('formats a prompt', () => {
    const n = newNote(text, 7, 24, 'Caching', 'Quantify this.');
    const p = notesAsPrompt('plan.md', [anchorNote(text, n)]);
    expect(p).toContain('# Review feedback for `plan.md`');
    expect(p).toContain('> The cache is fast');
    expect(p).toContain('In "Caching"');
  });
});

describe('paths', () => {
  it('resolves relative paths', () => {
    expect(resolvePath('/a/b', '../c/d.md')).toBe('/a/c/d.md');
    expect(resolvePath('/a/b', './img.png')).toBe('/a/b/img.png');
    expect(resolvePath('/a', '../../x.md')).toBe('/x.md');
  });
  it('handles Windows drive and UNC paths', () => {
    expect(resolvePath('C:\\docs\\specs', '../plan.md')).toBe('C:\\docs\\plan.md');
    expect(resolvePath('C:\\docs', 'sub/img.png')).toBe('C:\\docs\\sub\\img.png');
    expect(resolvePath('C:\\docs', '../../x.md')).toBe('C:\\x.md');
    expect(resolvePath('C:/docs', 'a.md')).toBe('C:\\docs\\a.md');
    expect(resolvePath('\\\\srv\\share\\docs', '../a.md')).toBe('\\\\srv\\share\\a.md');
    expect(resolvePath('C:\\docs', 'D:\\other\\a.md')).toBe('D:\\other\\a.md');
  });
  it('splits dirname / basename on either separator', () => {
    expect(dirname('/a/b.md')).toBe('/a');
    expect(dirname('/b.md')).toBe('/');
    expect(dirname('C:\\docs\\b.md')).toBe('C:\\docs');
    expect(dirname('C:\\b.md')).toBe('C:\\');
    expect(dirname('\\\\srv\\share\\b.md')).toBe('\\\\srv\\share\\');
    expect(basename('C:\\docs\\b.md')).toBe('b.md');
    expect(basename('/a/b.md')).toBe('b.md');
    expect(sep('C:\\a')).toBe('\\');
    expect(sep('C:/a/b')).toBe('\\');
    expect(sep('/a/b')).toBe('/');
  });
  it('trims trailing separators without breaking roots', () => {
    expect(trimTrailingSep('/a/b/')).toBe('/a/b');
    expect(trimTrailingSep('/')).toBe('/');
    expect(trimTrailingSep('C:\\docs\\')).toBe('C:\\docs');
    expect(trimTrailingSep('C:\\')).toBe('C:\\');
    expect(trimTrailingSep('C:/')).toBe('C:\\');
  });
  it('checks folder containment', () => {
    expect(inside('/a/b/c.md', '/a/b')).toBe(true);
    expect(inside('/a/bc.md', '/a/b')).toBe(false);
    expect(inside('/a/b', '/a/b')).toBe(false);
    expect(inside('/a/b/c.md', null)).toBe(false);
    expect(inside('/x.md', '/')).toBe(true);
    expect(inside('C:\\Docs\\a.md', 'C:\\docs')).toBe(true);
    expect(inside('C:/docs/sub/a.md', 'C:\\docs\\')).toBe(true);
    expect(inside('C:\\docs2\\a.md', 'C:\\docs')).toBe(false);
    expect(inside('C:\\a.md', 'C:\\')).toBe(true);
    expect(inside('/A/b/c.md', '/a/b')).toBe(false); // POSIX stays case-sensitive
  });
  it('treats drive paths as local, URLs as remote', () => {
    expect(isRemote('C:\\img.png')).toBe(false);
    expect(isRemote('c:/img.png')).toBe(false);
    expect(isRemote('https://x.y/a.png')).toBe(true);
    expect(isRemote('file:///a.png')).toBe(false);
  });
});

describe('shortcut labels', () => {
  it('keeps mac glyphs on macOS', () => {
    expect(kbdFor(true, 'Find (⌘F)')).toBe('Find (⌘F)');
  });
  it('spells out modifiers elsewhere', () => {
    expect(kbdFor(false, 'Find (⌘F)')).toBe('Find (Ctrl+F)');
    expect(kbdFor(false, '⌘⇧E')).toBe('Ctrl+Shift+E');
    expect(kbdFor(false, 'Back (⌘⌥←)')).toBe('Back (Ctrl+Alt+Left)');
    expect(kbdFor(false, 'Next change (⌘] or n)')).toBe('Next change (Ctrl+] or n)');
    expect(kbdFor(false, 'Toggle sidebar (⌘\\)')).toBe('Toggle sidebar (Ctrl+\\)');
    expect(kbdFor(false, '⌘↩')).toBe('Ctrl+Enter');
  });
});

describe('renderMarkdown', () => {
  it('splits front matter', () => {
    expect(splitFrontMatter('---\ntitle: x\n---\n# Hi').yaml).toBe('title: x');
  });
  it('sanitises scripts and renders GFM + math', async () => {
    const r = await renderMarkdown('---\ntitle: T\n---\n# Hi\n\n<script>alert(1)</script><img src=x onerror=alert(1)>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n$E=mc^2$\n\n~~gone~~ https://example.com\n');
    const html = r.blocks.map(x => x.html).join('');
    expect(r.frontMatter).toEqual({ title: 'T' });
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).toContain('<table>');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('katex');
    expect(html).toContain('<del>');
    expect(html).toContain('href="https://example.com"');
  });
  it('blocks remote images by default', async () => {
    const r = await renderMarkdown('![x](https://example.com/a.png)');
    expect(r.blocks[0].html).toContain('rl-blocked-img');
    expect(r.blocks[0].html).not.toContain('<img');
  });
});

describe('standalone HTML export', () => {
  it('is self-contained: no scripts, strict CSP, no UI chrome or change marks', async () => {
    const { buildStandaloneHtml } = await import('./export');
    const el = document.createElement('div');
    el.innerHTML = '<div class="rl-block rl-change rl-flash" data-chg="0"><div class="rl-code"><button class="rl-copy" data-noanchor="true">Copy</button><pre>x</pre></div></div><div class="rl-removed-marker" data-noanchor="true"></div>';
    const html = buildStandaloneHtml(el, 'T', 'light', {});
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script/i);
    const body = html.slice(html.indexOf('<main'));
    expect(body).toContain('<pre>x</pre>');
    expect(body).not.toContain('rl-copy');
    expect(body).not.toContain('rl-removed-marker');
    expect(body).not.toContain('rl-change');
  });
});
