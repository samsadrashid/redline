import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { buildDocx } from './docx';

async function documentXml(html: string) {
  const article = document.createElement('article');
  article.innerHTML = html;
  const blob = await buildDocx(article, 'Test');
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return zip.file('word/document.xml')!.async('string');
}

describe('buildDocx', () => {
  it('writes headings, inline styles, links, lists, tables and code', async () => {
    const xml = await documentXml(`
      <h1>Plan</h1>
      <p>Some <strong>bold</strong>, <em>italic</em> and <code>code</code> with a <a href="https://example.com">link</a>.</p>
      <ul><li>one<ul><li>nested</li></ul></li><li class="task-list-item"><input type="checkbox" checked> done</li></ul>
      <ol><li>first</li></ol>
      <table><thead><tr><th>Stop</th><th>Note</th></tr></thead><tbody><tr><td>Bridge</td><td>Herons</td></tr></tbody></table>
      <div class="rl-code" data-lang="ts"><button class="rl-copy">Copy</button><pre><code><span style="color:#D73A49">const</span> x = 1;
y();</code></pre></div>
      <blockquote><p>Quoted</p></blockquote>
      <div class="rl-fm"><div class="rl-fm-title">Front matter</div><dl><dt>status</dt><dd>draft</dd></dl></div>`);
    expect(xml).toContain('Heading1');
    expect(xml).toContain('>Plan<');
    expect(xml).toMatch(/<w:b\/>[\s\S]*bold/);
    expect(xml).toContain('<w:i/>');
    expect(xml).toContain('Menlo');
    expect(xml).toContain('w:hyperlink');
    expect(xml).toContain('w:numPr');
    expect(xml).toContain('>nested<');
    expect(xml).toContain('☑');
    expect(xml).toContain('w:tbl');
    expect(xml).toContain('>Herons<');
    expect(xml).toContain('D73A49'); // highlight colour kept
    expect(xml).toContain('>y();<');  // second code line is its own paragraph
    expect(xml).toContain('>Quoted<');
    expect(xml).toContain('>draft<');
    expect(xml).not.toContain('>Copy<'); // UI buttons are dropped
  });

  it('never fetches remote images: writes a placeholder instead', async () => {
    const xml = await documentXml('<p><img src="https://example.com/x.png" alt="chart"></p>');
    expect(xml).toContain('[chart]');
    expect(xml).not.toContain('w:drawing');
  });
});
