import { describe, it, expect } from 'vitest';
import { diffBlocks, countChanges } from './diff';
import { anchorNote, newNote, notesAsPrompt } from './notes';
import { resolvePath } from './paths';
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
