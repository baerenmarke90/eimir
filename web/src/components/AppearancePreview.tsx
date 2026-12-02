import type { CSSProperties } from 'react';
import type { AppearanceChoices } from '../client/appearanceDraft';
import { shownChoices } from '../client/appearanceDraft';
import {
  personColourPair,
  personColourVariables,
} from '../client/personColours';
import { DesignSketch } from './DesignSketch';
import { DiaryBackgroundArt } from './DiaryBackgroundArt';
import { DiarySheetArt } from './DiarySheet';
import { WorldArt } from './memoryWorlds/WorldArt';
import { WirReelStyleArt } from './WirReelStyleArt';
import './AppearancePreview.css';

export type AppearanceMissing = Record<
  'design' | 'colours' | 'world' | 'reel' | 'background',
  boolean
>;

export type AppearancePreviewKind = 'wir' | 'diary' | 'memories';

/** The diary as the calm list. */
export function DiaryListArt() {
  return (
    <span className="appearance-list-art">
      {['a', 'b', 'c', 'd'].map((row) => (
        <span key={row}>
          <i />
          <b />
        </span>
      ))}
    </span>
  );
}

/** The colours a drawing takes, except while the phone colours apply. */
export function previewColours(choices: AppearanceChoices): {
  'data-design-preview'?: string;
  style?: CSSProperties;
} {
  const shown = shownChoices(choices);
  return shown.systemColors
    ? {}
    : {
        'data-design-preview': shown.palette ?? shown.design,
        style: personColourVariables(
          personColourPair(shown.colours),
        ) as CSSProperties,
      };
}

/**
 * A small piece of the app as the choices would show it, drawn from the real
 * parts with sample content. It takes the colours of the chosen palette or
 * design, except while the phone colours apply: those live on the document, so
 * a scoped preview would promise colours the app does not show.
 */
export function AppearancePreview({
  choices,
  kind,
  missing,
}: {
  choices: AppearanceChoices;
  kind: AppearancePreviewKind;
  /** What could not be read is left blank, never drawn as if it were chosen. */
  missing: AppearanceMissing;
}) {
  const shown = shownChoices(choices);
  const unread = (value: unknown, read: boolean) =>
    (value === null && missing.design) || read;
  if (
    kind === 'wir'
      ? missing.design
      : kind === 'diary'
        ? choices.layout === 'album' &&
          unread(choices.background, missing.background)
        : unread(choices.world, missing.world)
  )
    return (
      <span
        className={`appearance-preview appearance-preview-${kind} appearance-preview-unknown`}
        aria-hidden="true"
      />
    );
  return (
    <span
      className={`appearance-preview appearance-preview-${kind}`}
      {...previewColours(choices)}
      aria-hidden="true"
    >
      {kind === 'wir' ? (
        <>
          <span className="appearance-preview-people">
            <i />
            <i />
          </span>
          <DesignSketch design={shown.design} scoped={false} />
          <span className="appearance-preview-reel">
            {missing.reel ? null : <WirReelStyleArt style={shown.reel} />}
          </span>
        </>
      ) : kind === 'diary' ? (
        shown.layout === 'album' ? (
          <span className="appearance-preview-album">
            <DiaryBackgroundArt background={shown.background} />
            <DiarySheetArt background={shown.background} />
          </span>
        ) : (
          <DiaryListArt />
        )
      ) : (
        <WorldArt world={shown.world} />
      )}
    </span>
  );
}
