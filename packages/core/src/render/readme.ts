export const README_START_MARKER = '<!-- archtide:start -->';
export const README_END_MARKER = '<!-- archtide:end -->';

function indexesOf(text: string, needle: string): number[] {
  const found: number[] = [];
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) {
    found.push(i);
  }
  return found;
}

/**
 * Replaces the content between the archtide markers with a mermaid code block.
 * Returns the README unchanged when the markers are missing, duplicated or out of order.
 * Keeps the README's line endings (`\r\n` or `\n`) and is idempotent.
 */
export function injectIntoReadme(readme: string, block: string): string {
  const starts = indexesOf(readme, README_START_MARKER);
  const ends = indexesOf(readme, README_END_MARKER);
  if (starts.length !== 1 || ends.length !== 1) return readme;
  const start = (starts[0] as number) + README_START_MARKER.length;
  const end = ends[0] as number;
  if (end < start) return readme;

  const eol = readme.includes('\r\n') ? '\r\n' : '\n';
  const body = block.replace(/\s+$/, '').replace(/\r?\n/g, eol);
  const content = `${eol}\`\`\`mermaid${eol}${body}${eol}\`\`\`${eol}`;
  return readme.slice(0, start) + content + readme.slice(end);
}
