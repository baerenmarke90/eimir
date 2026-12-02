import { type Command, type EditorState, Selection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { NoteBlock } from '../client/noteText';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import {
  activeFormat,
  blocksFromDoc,
  cleanPasted,
  createNoteState,
  splitPastedBreaks,
  toggleBold,
  toggleHighlight,
  toggleKind,
} from './noteEditorModel';
import { ComposerToolRow } from './PageComposer';
import './NoteText.css';

export interface NoteTextEditorProps {
  id: string;
  label: string;
  placeholder: string;
  initialBlocks: readonly NoteBlock[];
  maxLength: number;
  readOnly: boolean;
  autoFocus: boolean;
  onChange: (blocks: NoteBlock[]) => void;
}

const isEmptyDoc = (state: EditorState) =>
  state.doc.childCount === 1 &&
  state.doc.firstChild?.type.name === 'paragraph' &&
  state.doc.firstChild.content.size === 0;

/**
 * The writing area of a note with its five formatting buttons. The document lives in
 * the editor; a new `key` replaces it. Only this chunk loads the editor library.
 */
export default function NoteTextEditor({
  id,
  label,
  placeholder,
  initialBlocks,
  maxLength,
  readOnly,
  autoFocus,
  onChange,
}: NoteTextEditorProps) {
  const { t } = useTranslation();
  const mount = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [state, setState] = useState(() =>
    createNoteState(initialBlocks, maxLength),
  );
  const latest = useRef({ readOnly, onChange, tick: '', initial: state });
  latest.current.readOnly = readOnly;
  latest.current.onChange = onChange;
  latest.current.tick = t('noteText.editorCheckbox');

  useEffect(() => {
    if (!mount.current) return;
    const view = new EditorView(
      { mount: mount.current },
      {
        state: latest.current.initial,
        editable: () => !latest.current.readOnly,
        transformPasted: cleanPasted,
        transformPastedHTML: splitPastedBreaks,
        dispatchTransaction(tr) {
          const next = view.state.apply(tr);
          view.updateState(next);
          setState(next);
          if (next.doc !== tr.before)
            latest.current.onChange(blocksFromDoc(next.doc));
        },
        nodeViews: {
          check(node, owner, getPos) {
            const dom = document.createElement('div');
            dom.className = 'note-check-line';
            const box = document.createElement('button');
            box.type = 'button';
            box.className = 'note-check-box';
            box.contentEditable = 'false';
            box.tabIndex = -1;
            box.setAttribute('role', 'checkbox');
            const contentDOM = document.createElement('div');
            contentDOM.className = 'note-check-text';
            dom.append(box, contentDOM);
            let current = node;
            const paint = () => {
              const checked = String(Boolean(current.attrs.checked));
              dom.dataset.checked = checked;
              box.setAttribute('aria-checked', checked);
              box.setAttribute('aria-label', latest.current.tick);
            };
            paint();
            // Keep the caret and the keyboard where they are.
            box.addEventListener('mousedown', (event) =>
              event.preventDefault(),
            );
            box.addEventListener('click', () => {
              const pos = getPos();
              if (pos === undefined || latest.current.readOnly) return;
              owner.dispatch(
                owner.state.tr.setNodeMarkup(pos, undefined, {
                  ...current.attrs,
                  checked: !current.attrs.checked,
                }),
              );
            });
            return {
              dom,
              contentDOM,
              update(next) {
                if (next.type !== current.type) return false;
                current = next;
                paint();
                return true;
              },
              stopEvent: (event) => event.target === box,
              ignoreMutation: (mutation) =>
                !contentDOM.contains(mutation.target),
            };
          },
        },
      },
    );
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  const focusOnMount = useRef(autoFocus);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !focusOnMount.current) return;
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
    view.dom.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    // Re-evaluates `editable` and the accessible state when saving starts or ends.
    viewRef.current?.setProps({ editable: () => !readOnly });
  }, [readOnly]);

  function run(command: Command) {
    const view = viewRef.current;
    if (!view || readOnly) return;
    command(view.state, view.dispatch, view);
    view.focus();
  }

  const active = activeFormat(state);
  const tool = (
    name: 'heading' | 'bold' | 'highlight' | 'bullets' | 'checkbox',
    pressed: boolean,
    command: Command,
    face: ReactNode,
  ) => (
    <button
      type="button"
      className="note-format-tool"
      aria-label={t(`noteText.tool.${name}`)}
      aria-pressed={pressed}
      disabled={readOnly}
      // The text keeps the focus, so the keyboard stays open.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => run(command)}
    >
      {face}
    </button>
  );

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: an editable text area with formatting has no native element */}
      <div
        ref={mount}
        id={id}
        className="note-text note-text-editor"
        role="textbox"
        tabIndex={0}
        aria-multiline="true"
        aria-label={label}
        aria-placeholder={placeholder}
        aria-readonly={readOnly || undefined}
        data-placeholder={placeholder}
        data-empty={isEmptyDoc(state) || undefined}
        autoCapitalize="sentences"
        spellCheck
      />
      <ComposerToolRow>
        {tool(
          'heading',
          active.kind === 'HEADING',
          toggleKind('HEADING'),
          <span aria-hidden="true">{t('noteText.face.heading')}</span>,
        )}
        {tool(
          'bold',
          active.bold,
          toggleBold,
          <strong aria-hidden="true">{t('noteText.face.bold')}</strong>,
        )}
        {tool(
          'highlight',
          active.highlight,
          toggleHighlight,
          <span
            className="note-mark person-role-own"
            data-face="true"
            aria-hidden="true"
          >
            {t('noteText.face.highlight')}
          </span>,
        )}
        {tool(
          'bullets',
          active.kind === 'BULLET',
          toggleKind('BULLET'),
          <EimirIcon name="listen" />,
        )}
        {tool(
          'checkbox',
          active.kind === 'CHECK',
          toggleKind('CHECK'),
          <EimirIcon name="checkbox" />,
        )}
      </ComposerToolRow>
    </>
  );
}
