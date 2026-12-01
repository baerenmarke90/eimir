import { type ComponentType, useEffect, useState } from 'react';
import { useTranslation } from '../i18n';
import type { NoteTextEditorProps } from './NoteTextEditor';
import { UiState } from './UiState';

/**
 * Loads the writing area only when a note is written. It is deliberately not part of
 * the background prefetch: reading notes never downloads the editor. A failed load
 * offers another try and leaves the page around it, with its draft, untouched.
 */
let loaded: ComponentType<NoteTextEditorProps> | null = null;

export function LazyNoteTextEditor(props: NoteTextEditorProps) {
  const { t } = useTranslation();
  const [, setReady] = useState(Boolean(loaded));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loaded) return;
    let live = true;
    // `attempt` is a dependency so that the button below starts a new load.
    void attempt;
    import('./NoteTextEditor').then(
      (module) => {
        loaded = module.default;
        if (live) setReady(true);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  if (loaded) {
    const Editor = loaded;
    return <Editor {...props} />;
  }
  if (failed)
    return (
      <UiState
        kind="error"
        title={t('noteText.loadFailed')}
        action={
          <button
            type="button"
            className="tertiary"
            onClick={() => {
              setFailed(false);
              setAttempt((count) => count + 1);
            }}
          >
            {t('common.retry')}
          </button>
        }
      />
    );
  return (
    <p className="note-text-loading" role="status">
      {t('states.loading.title')}
    </p>
  );
}
