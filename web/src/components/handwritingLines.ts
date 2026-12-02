/** One rendered line of text: its words and its width in CSS px. */
export interface TextLine {
  text: string;
  width: number;
}

function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl)
    return [
      ...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
        text,
      ),
    ].map((part) => part.segment);
  return [...text];
}

/**
 * The lines the browser broke `element`'s single text node into. Null when
 * there is no layout to read; the caller then shows the words at once.
 */
export function measureLines(element: HTMLElement): TextLine[] | null {
  const node = element.firstChild;
  if (!(node instanceof Text) || !node.data) return null;
  const range = document.createRange();
  if (typeof range.getClientRects !== 'function') return null;
  const tall = element.getBoundingClientRect().height;
  if (!tall) return null;
  const lines: (TextLine & { left: number; right: number; mid: number })[] = [];
  let offset = 0;
  let breaks = 0;
  for (const part of graphemes(node.data)) {
    range.setStart(node, offset);
    offset += part.length;
    range.setEnd(node, offset);
    if (part === '\n' || part === '\r\n') {
      breaks += 1;
      continue;
    }
    const box = range.getClientRects()[0];
    if (!box || (!box.width && !part.trim())) continue;
    const mid = (box.top + box.bottom) / 2;
    const line = lines.at(-1);
    // Emoji are taller than letters, so lines are told apart by their middle.
    if (line && Math.abs(mid - line.mid) < box.height / 2) {
      line.text += part;
      line.left = Math.min(line.left, box.left);
      line.right = Math.max(line.right, box.right);
    } else if (part.trim()) {
      // Empty lines keep their place, so nothing moves when the writing ends.
      for (let blank = 1; lines.length && blank < breaks; blank += 1)
        lines.push({ text: '', width: 0, left: 0, right: 0, mid });
      breaks = 0;
      lines.push({
        text: part,
        width: 0,
        left: box.left,
        right: box.right,
        mid,
      });
    }
  }
  return lines.length
    ? lines.map(({ text, left, right }) => ({
        text: text.trimEnd() || '\u00A0',
        width: right - left,
      }))
    : null;
}
