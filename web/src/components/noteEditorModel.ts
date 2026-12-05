/*
 * The note editor's document: one node per line and three marks. The schema is the
 * allowlist; whatever is pasted or typed can only become one of these nodes.
 */
import { baseKeymap, splitBlockAs, toggleMark } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import {
  Fragment,
  type Mark,
  type Node as ProseNode,
  Schema,
  Slice,
} from 'prosemirror-model';
import {
  type Command,
  EditorState,
  Plugin,
  type Transaction,
} from 'prosemirror-state';
import type { NoteBlock, NoteRun } from '../client/noteText';
import { noteTextLength } from '../client/noteText';

export type NoteBlockKind = NoteBlock['kind'];

const line = { content: 'text*', group: 'block', defining: true } as const;

export const noteSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      ...line,
      parseDOM: [{ tag: 'li > p', skip: true, priority: 60 }, { tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    heading: {
      ...line,
      parseDOM: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => ({ tag })),
      toDOM: () => ['h2', 0],
    },
    bullet: {
      ...line,
      parseDOM: [{ tag: 'li' }, { tag: 'p[data-note-bullet]', priority: 60 }],
      toDOM: () => ['p', { 'data-note-bullet': '' }, 0],
    },
    check: {
      ...line,
      attrs: { id: { default: null }, checked: { default: false } },
      parseDOM: [
        {
          tag: 'p[data-note-check]',
          priority: 60,
          getAttrs: (node) => ({
            checked: node.getAttribute('data-note-check') === 'true',
          }),
        },
      ],
      toDOM: (node) => [
        'p',
        { 'data-note-check': String(Boolean(node.attrs.checked)) },
        0,
      ],
    },
    text: { group: 'inline' },
  },
  marks: {
    bold: {
      parseDOM: [
        { tag: 'strong' },
        {
          tag: 'b',
          getAttrs: (node) => node.style.fontWeight !== 'normal' && null,
        },
        {
          style: 'font-weight',
          getAttrs: (value) => /^(bold|[6-9]\d\d)$/.test(value) && null,
        },
      ],
      toDOM: () => ['strong', 0],
    },
    // Two marks, not one with a person: text typed behind the other person's
    // highlight must not continue it, text typed behind one's own does.
    highlightOwn: {
      excludes: 'highlightOwn highlightPartner',
      parseDOM: [{ tag: 'mark' }],
      toDOM: () => ['mark', { class: 'note-mark person-role-own' }, 0],
    },
    highlightPartner: {
      excludes: 'highlightOwn highlightPartner',
      inclusive: false,
      toDOM: () => ['mark', { class: 'note-mark person-role-partner' }, 0],
    },
  },
});

const { nodes, marks } = noteSchema;

const NODE_OF: Record<NoteBlockKind, string> = {
  PARAGRAPH: 'paragraph',
  HEADING: 'heading',
  BULLET: 'bullet',
  CHECK: 'check',
};
const KIND_OF = Object.fromEntries(
  Object.entries(NODE_OF).map(([kind, name]) => [name, kind]),
) as Record<string, NoteBlockKind>;

function runMarks(run: NoteRun): Mark[] {
  return [
    ...(run.bold ? [marks.bold.create()] : []),
    ...(run.highlight === 'OWN' ? [marks.highlightOwn.create()] : []),
    ...(run.highlight === 'PARTNER' ? [marks.highlightPartner.create()] : []),
  ];
}

export function docFromBlocks(blocks: readonly NoteBlock[]): ProseNode {
  const children = blocks.map((block) =>
    nodes[NODE_OF[block.kind]].create(
      block.kind === 'CHECK'
        ? { id: block.id ?? null, checked: Boolean(block.checked) }
        : null,
      block.runs
        .filter((run) => run.text)
        .map((run) => noteSchema.text(run.text, runMarks(run))),
    ),
  );
  return nodes.doc.create(
    null,
    children.length > 0 ? children : [nodes.paragraph.create()],
  );
}

export function blocksFromDoc(doc: ProseNode): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  doc.forEach((node) => {
    const runs: NoteRun[] = [];
    node.forEach((child) => {
      const own = marks.highlightOwn.isInSet(child.marks);
      const partner = marks.highlightPartner.isInSet(child.marks);
      runs.push({
        text: child.text ?? '',
        ...(marks.bold.isInSet(child.marks) ? { bold: true } : {}),
        ...(own ? { highlight: 'OWN' as const } : {}),
        ...(partner ? { highlight: 'PARTNER' as const } : {}),
      });
    });
    const kind = KIND_OF[node.type.name];
    blocks.push(
      kind === 'CHECK'
        ? {
            kind,
            runs,
            id: node.attrs.id as string | null,
            checked: Boolean(node.attrs.checked),
          }
        : { kind, runs },
    );
  });
  return blocks;
}

function selectedLines(
  state: EditorState,
): Array<{ node: ProseNode; pos: number }> {
  const lines: Array<{ node: ProseNode; pos: number }> = [];
  state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => {
    if (n.isTextblock) lines.push({ node: n, pos });
  });
  return lines;
}

/** Turn the selected lines into this kind, or back into plain lines. */
export function toggleKind(kind: Exclude<NoteBlockKind, 'PARAGRAPH'>): Command {
  return (state, dispatch) => {
    const lines = selectedLines(state);
    const type = nodes[NODE_OF[kind]];
    const target = lines.every(({ node }) => node.type === type)
      ? nodes.paragraph
      : type;
    if (dispatch) {
      const tr = state.tr;
      for (const { node, pos } of lines)
        if (node.type !== target) tr.setNodeMarkup(pos, target, {});
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export const toggleBold: Command = toggleMark(marks.bold);

/** Highlight in one's own colour; a selection that has a highlight loses it. */
export const toggleHighlight: Command = (state, dispatch) => {
  const { from, to, empty } = state.selection;
  const active = activeFormat(state).highlight;
  if (!dispatch) return true;
  const tr = state.tr;
  if (empty) {
    tr.removeStoredMark(marks.highlightOwn);
    tr.removeStoredMark(marks.highlightPartner);
    if (!active) tr.addStoredMark(marks.highlightOwn.create());
  } else if (active) {
    tr.removeMark(from, to, marks.highlightOwn);
    tr.removeMark(from, to, marks.highlightPartner);
  } else {
    tr.addMark(from, to, marks.highlightOwn.create());
  }
  dispatch(tr);
  return true;
};

export interface ActiveFormat {
  kind: NoteBlockKind | null;
  bold: boolean;
  highlight: boolean;
}

/** What the bar shows as pressed. */
export function activeFormat(state: EditorState): ActiveFormat {
  const { from, to, empty, $from } = state.selection;
  const kinds = new Set(
    selectedLines(state).map(({ node }) => KIND_OF[node.type.name]),
  );
  const has = (type: (typeof marks)[string]) =>
    empty
      ? Boolean(type.isInSet(state.storedMarks ?? $from.marks()))
      : state.doc.rangeHasMark(from, to, type);
  return {
    kind: kinds.size === 1 ? ([...kinds][0] ?? null) : null,
    bold: has(marks.bold),
    highlight: has(marks.highlightOwn) || has(marks.highlightPartner),
  };
}

/** Enter: the next entry, or the end of the list on an empty one. */
export const splitLine: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  const node = $from.parent;
  const isEntry = node.type === nodes.bullet || node.type === nodes.check;
  if (empty && isEntry && node.content.size === 0) {
    dispatch?.(state.tr.setNodeMarkup($from.before(), nodes.paragraph, {}));
    return true;
  }
  return splitBlockAs((previous, atEnd) => {
    if (previous.type === nodes.check)
      return { type: nodes.check, attrs: { id: null, checked: false } };
    if (previous.type === nodes.heading && atEnd)
      return { type: nodes.paragraph };
    return { type: previous.type };
  })(state, dispatch, view);
};

/** Backspace at the start of a formatted line makes it a plain one first. */
export const unformatLine: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0 || $from.parent.type === nodes.paragraph)
    return false;
  dispatch?.(state.tr.setNodeMarkup($from.before(), nodes.paragraph, {}));
  return true;
};

/** Pasted highlights become the writer's own; a copied box gets its own identity. */
export function cleanPasted(slice: Slice): Slice {
  const clean = (fragment: Fragment): Fragment => {
    const children: ProseNode[] = [];
    fragment.forEach((node) => {
      if (node.isText) {
        const kept = node.marks.filter(
          (mark) => mark.type !== marks.highlightPartner,
        );
        children.push(
          node.mark(
            kept.length === node.marks.length
              ? node.marks
              : marks.highlightOwn.create().addToSet(kept),
          ),
        );
      } else {
        children.push(
          node.type.create(
            node.type === nodes.check ? { ...node.attrs, id: null } : null,
            clean(node.content),
          ),
        );
      }
    });
    return Fragment.from(children);
  };
  return new Slice(clean(slice.content), slice.openStart, slice.openEnd);
}

/** A line break inside pasted text starts a new line; there is no soft break. */
export function splitPastedBreaks(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '</p><p>');
}

export function createNoteState(
  blocks: readonly NoteBlock[],
  maxLength: number,
): EditorState {
  return EditorState.create({
    doc: docFromBlocks(blocks),
    plugins: [
      history(),
      keymap({
        Enter: splitLine,
        'Shift-Enter': splitLine,
        Backspace: unformatLine,
        'Mod-b': toggleBold,
        'Mod-z': undo,
        'Mod-y': redo,
        'Shift-Mod-z': redo,
      }),
      keymap(baseKeymap),
      new Plugin({
        // Typing stops at the length the server accepts; deleting always works.
        filterTransaction(tr: Transaction, state: EditorState) {
          if (!tr.docChanged) return true;
          const next = noteTextLength(blocksFromDoc(tr.doc));
          return (
            next <= maxLength ||
            next <= noteTextLength(blocksFromDoc(state.doc))
          );
        },
      }),
    ],
  });
}
