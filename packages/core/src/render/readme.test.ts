import { describe, expect, it } from 'vitest';
import { injectIntoReadme } from './readme.js';

const block = 'graph LR\n  m_a["a"]';

describe('injectIntoReadme', () => {
  it('replaces the content between the markers with a mermaid fence', () => {
    const readme = [
      '# Project',
      '',
      '<!-- archtide:start -->',
      'old diagram',
      '<!-- archtide:end -->',
      '',
      'More text',
      '',
    ].join('\n');
    expect(injectIntoReadme(readme, block)).toBe(
      [
        '# Project',
        '',
        '<!-- archtide:start -->',
        '```mermaid',
        'graph LR',
        '  m_a["a"]',
        '```',
        '<!-- archtide:end -->',
        '',
        'More text',
        '',
      ].join('\n'),
    );
  });

  it('works when the markers are adjacent on one line', () => {
    expect(injectIntoReadme('x <!-- archtide:start --><!-- archtide:end --> y', 'A')).toBe(
      'x <!-- archtide:start -->\n```mermaid\nA\n```\n<!-- archtide:end --> y',
    );
  });

  it('is idempotent', () => {
    const readme = 'a\n<!-- archtide:start -->\n<!-- archtide:end -->\nb\n';
    const once = injectIntoReadme(readme, block);
    expect(injectIntoReadme(once, block)).toBe(once);
  });

  it('preserves CRLF line endings, including inside the block', () => {
    const readme = '# T\r\n<!-- archtide:start -->\r\nold\r\n<!-- archtide:end -->\r\n';
    expect(injectIntoReadme(readme, block)).toBe(
      '# T\r\n<!-- archtide:start -->\r\n```mermaid\r\ngraph LR\r\n  m_a["a"]\r\n```\r\n<!-- archtide:end -->\r\n',
    );
  });

  it('normalizes CRLF in the block to LF for LF READMEs and trims trailing newlines', () => {
    const readme = '<!-- archtide:start --><!-- archtide:end -->';
    expect(injectIntoReadme(readme, 'a\r\nb\n\n')).toBe(
      '<!-- archtide:start -->\n```mermaid\na\nb\n```\n<!-- archtide:end -->',
    );
  });

  it.each([
    ['no markers', '# Title\n'],
    ['only start', '<!-- archtide:start -->\n'],
    ['only end', '<!-- archtide:end -->\n'],
    ['end before start', '<!-- archtide:end -->\n<!-- archtide:start -->\n'],
    [
      'duplicate start',
      '<!-- archtide:start -->\n<!-- archtide:start -->\n<!-- archtide:end -->\n',
    ],
    [
      'duplicate end',
      '<!-- archtide:start -->\n<!-- archtide:end -->\n<!-- archtide:end -->\n',
    ],
  ])('returns the README unchanged when markers are malformed (%s)', (_name, readme) => {
    expect(injectIntoReadme(readme, block)).toBe(readme);
  });
});
