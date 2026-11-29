import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  type AppearanceChanges,
  type AppearanceChoices,
  type AppearanceKey,
  changedChoices,
  needsPro,
  readAppearanceDraft,
  saveAppearanceChoices,
  writeAppearanceDraft,
} from './appearanceDraft';
import { useAppearanceWriter } from './appearanceSave';
import { useDiaryBackground } from './diaryBackgroundContext';
import { useMemoryWorld } from './memoryWorldContext';
import { usePersonColours } from './personColoursContext';
import {
  setSystemColorsEnabled,
  subscribeSystemColorsEnabled,
  systemColorsEnabled,
} from './systemColors';
import { useDiaryLayout } from './useDiaryLayout';
import { useWirDesign } from './wirDesign';
import { useWirReelStyle } from './wirReelStyleContext';

/**
 * The appearance as saved, the person's draft over it and applying it. Only
 * the changes are kept, so a choice made on another device updates the base
 * under an open draft.
 */
export function useAppearanceDraft() {
  const writer = useAppearanceWriter();
  const design = useWirDesign();
  const colours = usePersonColours();
  const world = useMemoryWorld();
  const reel = useWirReelStyle();
  const background = useDiaryBackground();
  const [layout, setLayout] = useDiaryLayout();
  const systemColors = useSyncExternalStore(
    subscribeSystemColorsEnabled,
    systemColorsEnabled,
    systemColorsEnabled,
  );
  const scope = writer?.scope ?? '';
  const [changes, setChanges] = useState<AppearanceChanges>(() =>
    readAppearanceDraft(scope),
  );
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<unknown>(null);
  const saving = useRef(false);

  // Asked once per visit; a failed read is retried by the footer.
  const inspect = useRef(design?.inspectCapability);
  useEffect(() => inspect.current?.(), []);

  const base: AppearanceChoices | null =
    design && colours && world && reel && background
      ? {
          design: design.current,
          palette: design.palette,
          colours: colours.colours,
          world: world.followsDesign === true ? null : world.world,
          reel: reel.followsDesign === true ? null : reel.style,
          background:
            background.followsDesign === true ? null : background.background,
          layout,
          systemColors,
        }
      : null;
  const draft: AppearanceChoices | null = base && { ...base, ...changes };
  const changed = base ? changedChoices(base, changes) : [];

  const update = useCallback(
    (next: AppearanceChanges) => {
      writeAppearanceDraft(scope, next);
      setChanges(next);
    },
    [scope],
  );

  const set = useCallback(
    <K extends AppearanceKey>(key: K, value: AppearanceChoices[K]) => {
      setStatus('idle');
      setError(null);
      update({ ...readAppearanceDraft(scope), [key]: value });
    },
    [scope, update],
  );

  const discard = useCallback(() => {
    setError(null);
    setStatus('idle');
    update({});
  }, [update]);

  const etag = design?.preference.isPlaceholderData
    ? undefined
    : design?.preference.data?.etag;

  /** Applies `next`, or the draft. Resolves to whether all of it was applied. */
  async function apply(next: AppearanceChanges = changes): Promise<boolean> {
    if (!base || !writer || saving.current) return false;
    saving.current = true;
    setStatus('saving');
    setError(null);
    try {
      await saveAppearanceChoices(base, next, {
        online: navigator.onLine !== false,
        writeServer: async (patch) => {
          if (!etag) throw new Error('The appearance has not been read yet.');
          await writer.write(patch, etag);
        },
        writeLayout: setLayout,
        writeSystemColors: setSystemColorsEnabled,
      });
      update({});
      setStatus('saved');
      return true;
    } catch (caught) {
      setError(caught);
      setStatus('idle');
      return false;
    } finally {
      saving.current = false;
    }
  }

  // Undo runs later, from the snackbar: against the state of that moment.
  const latestApply = useRef(apply);
  latestApply.current = apply;
  const requestUndo = useCallback((before: AppearanceChanges) => {
    void latestApply.current(before);
  }, []);

  const capability = design?.capability;
  const pro =
    capability?.isSuccess && !capability.isFetching
      ? capability.data
      : undefined;

  return {
    base,
    draft,
    changed,
    set,
    discard,
    apply,
    requestUndo,
    status,
    error,
    /** Undefined while it is not known. */
    pro,
    proFailed: capability?.isError === true,
    retryPro: () => void capability?.refetch(),
    needsPro: base ? needsPro(base, changes) : false,
    /** A read that is missing: its row and options show a placeholder. */
    missing: {
      design: !etag,
      colours: colours?.unknown !== false,
      world: world?.unknown !== false,
      reel: reel?.unknown !== false,
      background: background?.unknown !== false,
    },
    followsKnown:
      background?.followsDesign !== undefined &&
      world?.followsDesign !== undefined &&
      reel?.followsDesign !== undefined,
    retry: () => writer?.refresh(),
  };
}

export type AppearanceDraft = ReturnType<typeof useAppearanceDraft>;
