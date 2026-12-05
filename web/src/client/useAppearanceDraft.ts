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
  type FollowingKey,
  needsPro,
  ownChoices,
  readAppearanceDraft,
  saveAppearanceChoices,
  withChoice,
  withoutUnchanged,
  writeAppearanceDraft,
} from './appearanceDraft';
import { useAppearanceWriter } from './appearanceSave';
import { useDiaryBackground } from './diaryBackgroundContext';
import { useMemoryWorld } from './memoryWorldContext';
import { usePersonColours } from './personColoursContext';
import {
  setSystemColorsEnabled,
  subscribeSystemColorsActive,
  systemColorsActive,
  systemColorsEnabled,
} from './systemColors';
import { useDiaryLayout } from './useDiaryLayout';
import { useWirDesign } from './wirDesign';
import { useWirReelStyle } from './wirReelStyleContext';

/**
 * The appearance as saved, the person's draft over it and applying it. Only
 * the changes are kept, so a choice made on another device updates the base
 * under an open draft. Each page has its own draft: what one page tried neither
 * shows nor blocks on another.
 */
export function useAppearanceDraft(page: string) {
  const writer = useAppearanceWriter();
  const design = useWirDesign();
  const colours = usePersonColours();
  const world = useMemoryWorld();
  const reel = useWirReelStyle();
  const background = useDiaryBackground();
  const [layout, setLayout] = useDiaryLayout();
  const systemColors = useSyncExternalStore(
    subscribeSystemColorsActive,
    systemColorsActive,
    systemColorsActive,
  );
  const scope = `${writer?.scope ?? ''}#${page}`;
  const [changes, setChanges] = useState<AppearanceChanges>(() =>
    readAppearanceDraft(scope),
  );
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<unknown>(null);
  const saving = useRef(false);

  // Asked once per visit; a failed read is retried by the footer.
  const inspect = useRef(design?.inspectCapability);
  useEffect(() => inspect.current?.(), []);

  const etag = design?.preference.isPlaceholderData
    ? undefined
    : design?.preference.data?.etag;
  /** Not read: its row and options show a placeholder, never a default. */
  const missing = {
    design: !etag,
    colours: colours?.unknown !== false,
    world: world?.unknown !== false,
    reel: reel?.unknown !== false,
    background: background?.unknown !== false,
  };
  /** Not read and no longer on its way. */
  const failed = {
    design: missing.design && design?.preference.isError === true,
    colours: missing.colours && colours?.failed === true,
    world: missing.world && world?.failed === true,
    reel: missing.reel && reel?.failed === true,
    background: missing.background && background?.failed === true,
  };
  const known = (key: AppearanceKey) =>
    key === 'palette'
      ? !missing.design
      : key === 'layout' || key === 'systemColors' || !missing[key];

  const base: AppearanceChoices | null =
    design && colours && world && reel && background
      ? {
          design: design.current,
          palette: design.palette,
          colours: colours.colours,
          world:
            missing.world || world.followsDesign === true ? null : world.world,
          reel: missing.reel || reel.followsDesign === true ? null : reel.style,
          background:
            missing.background || background.followsDesign === true
              ? null
              : background.background,
          layout,
          systemColors,
        }
      : null;
  const draft: AppearanceChoices | null = base && { ...base, ...changes };
  const changed = base ? changedChoices(base, changes) : [];
  const ruled = {
    world: world?.followsDesign !== undefined,
    reel: reel?.followsDesign !== undefined,
    background: background?.followsDesign !== undefined,
  };
  /** Chosen by the person; an older server does not say, so nothing is claimed. */
  const own: FollowingKey[] = base
    ? ownChoices(base).filter((key) =>
        key === 'palette' ? !missing.design : ruled[key],
      )
    : [];

  const update = useCallback(
    (next: AppearanceChanges) => {
      writeAppearanceDraft(scope, next);
      setChanges(next);
    },
    [scope],
  );

  // A choice taken back, or made on another device meanwhile, is no change.
  const pruned = base && withoutUnchanged(base, changes, known);
  useEffect(() => {
    if (pruned && pruned !== changes && !saving.current) update(pruned);
  }, [pruned, changes, update]);

  function set<K extends AppearanceKey>(key: K, value: AppearanceChoices[K]) {
    if (!base || saving.current) return;
    setStatus('idle');
    setError(null);
    update(withChoice(base, readAppearanceDraft(scope), key, value));
  }

  const discard = useCallback(() => {
    setError(null);
    setStatus('idle');
    update({});
  }, [update]);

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
        writeSystemColors: (enabled) => {
          setSystemColorsEnabled(enabled);
          // The store swallows a blocked storage.
          if (systemColorsEnabled() !== enabled)
            throw new Error('The phone colours could not be stored.');
        },
      });
      if (next === changes) update({});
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
    undoReset: writer?.undoReset,
    status,
    error,
    /** Undefined while it is not known. */
    pro,
    proFailed: capability?.isError === true,
    retryPro: () => void capability?.refetch(),
    needsPro: base ? needsPro(base, changes) : false,
    missing,
    failed,
    own,
    ruled,
    followsKnown: ruled.background && ruled.world && ruled.reel,
    retry: () => writer?.refresh(),
  };
}

export type AppearanceDraft = ReturnType<typeof useAppearanceDraft>;
