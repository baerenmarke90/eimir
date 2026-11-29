import type { CSSProperties } from 'react';
import type { AppearanceChoices } from '../client/appearanceDraft';
import { shownChoices } from '../client/appearanceDraft';
import {
  personColourPair,
  personColourVariables,
} from '../client/personColours';
import { DesignSketch } from './DesignSketch';
import { DiaryBackgroundArt } from './DiaryBackgroundArt';
import { WorldArt } from './memoryWorlds/WorldArt';
import { WirReelStyleArt } from './WirReelStyleArt';
import './AppearancePreview.css';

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

/**
 * A small piece of the app as the choices would show it, drawn from the real
 * parts with sample content. It takes the colours of the chosen palette or
 * design, except while the phone colours apply: those live on the document, so
 * a scoped preview would promise colours the app does not show.
 */
export function AppearancePreview({
  choices,
  kind,
}: {
  choices: AppearanceChoices;
  kind: AppearancePreviewKind;
}) {
  const shown = shownChoices(choices);
  return (
    <span
      className={`appearance-preview appearance-preview-${kind}`}
      data-design-preview={
        shown.systemColors ? undefined : (shown.palette ?? shown.design)
      }
      style={
        shown.systemColors
          ? undefined
          : (personColourVariables(
              personColourPair(shown.colours),
            ) as CSSProperties)
      }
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
            <WirReelStyleArt style={shown.reel} />
          </span>
        </>
      ) : kind === 'diary' ? (
        shown.layout === 'album' ? (
          <DiaryBackgroundArt background={shown.background} />
        ) : (
          <DiaryListArt />
        )
      ) : (
        <WorldArt world={shown.world} />
      )}
    </span>
  );
}
