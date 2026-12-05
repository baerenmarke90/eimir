// @vitest-environment jsdom
import { DOMParser as ProseParser, Slice } from 'prosemirror-model';
import {
  type Command,
  type EditorState,
  TextSelection,
} from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { type NoteBlock, noteTextWrite } from '../client/noteText';
import {
  activeFormat,
  blocksFromDoc,
  cleanPasted,
  createNoteState,
  docFromBlocks,
  noteSchema,
  splitLine,
  splitPastedBreaks,
  toggleBold,
  toggleHighlight,
  toggleKind,
  unformatLine,
} from './noteEditorModel';

const FORMATTED: NoteBlock[] = [
  { kind: 'HEADING', runs: [{ text: 'Arrival' }] },
  {
    kind: 'PARAGRAPH',
    runs: [{ text: 'Code ' }, { text: '4711', bold: true }],
  },
  { kind: 'PARAGRAPH', runs: [{ text: 'Breakfast?', highlight: 'PARTNER' }] },
  { kind: 'BULLET', runs: [{ text: 'towels' }] },
  { kind: 'CHECK', runs: [{ text: 'pack' }], id: 'box-1', checked: true },
];
const line = (text: string): NoteBlock => ({
  kind: 'PARAGRAPH',
  runs: text ? [{ text }] : [],
});

function at(state: EditorState, from: number, to = from): EditorState {
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, from, to)),
  );
}
function run(state: EditorState, command: Command): EditorState {
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return next;
}
const blocks = (state: EditorState) => blocksFromDoc(state.doc);
const start = (...content: NoteBlock[]) => createNoteState(content, 20_000);

function paste(html: string): NoteBlock[] {
  const body = document.createElement('div');
  body.innerHTML = splitPastedBreaks(html);
  const slice = ProseParser.fromSchema(noteSchema).parseSlice(body);
  const clean = cleanPasted(slice);
  return blocksFromDoc(noteSchema.nodes.doc.create(null, clean.content));
}

describe('note editor model', () => {
  it('reads and writes every format without loss', () => {
    expect(blocksFromDoc(docFromBlocks(FORMATTED))).toEqual(FORMATTED);
  });

  it('turns lines into a kind and back', () => {
    const state = at(start(line('a'), line('b')), 1, 5);
    const checked = run(state, toggleKind('CHECK'));
    expect(blocks(checked).map((block) => block.kind)).toEqual([
      'CHECK',
      'CHECK',
    ]);
    expect(activeFormat(checked).kind).toBe('CHECK');
    expect(blocks(run(checked, toggleKind('CHECK')))).toEqual([
      line('a'),
      line('b'),
    ]);
  });

  it('sets bold and an own highlight on the selection', () => {
    let state = at(start(line('abc')), 2, 4);
    state = run(run(state, toggleBold), toggleHighlight);
    expect(blocks(state)[0].runs).toEqual([
      { text: 'a' },
      { text: 'bc', bold: true, highlight: 'OWN' },
    ]);
    expect(activeFormat(state)).toMatchObject({ bold: true, highlight: true });
  });

  it("removes the other person's highlight but never sets one", () => {
    const state = at(start(FORMATTED[2]), 1, 11);
    expect(blocks(run(state, toggleHighlight))).toEqual([line('Breakfast?')]);
  });

  it("does not continue the other person's highlight behind it", () => {
    const state = at(start(FORMATTED[2]), 11);
    const typed = state.apply(state.tr.insertText(' Yes'));
    expect(blocks(typed)[0].runs).toEqual([
      { text: 'Breakfast?', highlight: 'PARTNER' },
      { text: ' Yes' },
    ]);
  });

  it('continues a list on Enter with a fresh open box and ends it on an empty one', () => {
    const next = run(at(start(FORMATTED[4]), 5), splitLine);
    expect(blocks(next)).toEqual([
      FORMATTED[4],
      { kind: 'CHECK', runs: [], id: null, checked: false },
    ]);
    expect(blocks(run(next, splitLine))[1]).toEqual(line(''));
  });

  it('continues a heading as text', () => {
    const next = run(at(start(FORMATTED[0]), 8), splitLine);
    expect(blocks(next)[1]).toEqual(line(''));
  });

  it('unformats a line before joining it on Backspace', () => {
    expect(blocks(run(at(start(FORMATTED[3]), 1), unformatLine))).toEqual([
      line('towels'),
    ]);
  });

  it('keeps only allowed formatting of pasted text', () => {
    expect(
      paste(
        '<h3>Head</h3><p><i>it</i><b>bold</b><img src=x onerror=alert(1)><a href="javascript:alert(1)">link</a></p><ul><li><p>one</p></li></ul><script>alert(1)</script><p>a<br>b</p>',
      ),
    ).toEqual([
      { kind: 'HEADING', runs: [{ text: 'Head' }] },
      {
        kind: 'PARAGRAPH',
        runs: [{ text: 'it' }, { text: 'bold', bold: true }, { text: 'link' }],
      },
      { kind: 'BULLET', runs: [{ text: 'one' }] },
      line('a'),
      line('b'),
    ]);
  });

  it("makes pasted highlights the writer's own and gives copied boxes no identity", () => {
    const doc = docFromBlocks([FORMATTED[2], FORMATTED[4]]);
    const clean = cleanPasted(new Slice(doc.content, 0, 0));
    const pasted = blocksFromDoc(
      noteSchema.nodes.doc.create(null, clean.content),
    );
    expect(pasted[0].runs[0].highlight).toBe('OWN');
    expect(pasted[1]).toMatchObject({ id: null, checked: true });
  });

  it('stops at the length the server accepts but always allows deleting', () => {
    const state = createNoteState([line('abc')], 3);
    expect(blocks(state.apply(state.tr.insertText('d', 4)))).toEqual([
      line('abc'),
    ]);
    expect(blocks(state.apply(state.tr.delete(1, 2)))).toEqual([line('bc')]);
  });
});

describe('what a write sends', () => {
  it('keeps unformatted text the plain body it always was', () => {
    expect(
      noteTextWrite(
        [line('a'), { kind: 'BULLET', runs: [{ text: 'b' }] }],
        false,
      ),
    ).toEqual({ body: 'a\n• b' });
  });

  it('sends blocks for formatted text, and to remove formatting', () => {
    expect(noteTextWrite([FORMATTED[0]], false)).toEqual({
      blocks: [FORMATTED[0]],
    });
    expect(noteTextWrite([line('a')], true)).toEqual({ blocks: [line('a')] });
  });

  it('writes text with more lines than the server takes as plain text', () => {
    const long = Array.from({ length: 2001 }, () => line('x'));
    expect(noteTextWrite([FORMATTED[4], ...long], true)).toEqual({
      body: ['☑ pack', ...long.map(() => 'x')].join('\n'),
    });
  });
});
