import { type ReactNode, type RefObject, useRef, useState } from 'react';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { NativeDateField } from './NativeDateField';
import { PlaceChoicePicker } from './PlaceChoicePicker';
import { ShortTaskSheet } from './ShortTaskSheet';

export interface ChapterDraft {
  title: string;
  description: string;
  startOn: string;
  endOn: string;
  placeId: string;
}

/** One form for capture and correction: same fields, same order. */
export function ChapterForm({
  apis,
  spaceId,
  draft,
  onChange,
  disabled,
  placeName,
  captureAdmission,
  placePending,
  onPlacePendingChange,
  titleRef,
  saveLabel,
  onSubmit,
  children,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  draft: ChapterDraft;
  onChange: (values: Partial<ChapterDraft>) => void;
  disabled: boolean;
  placeName?: string;
  captureAdmission: () => () => boolean;
  placePending: boolean;
  onPlacePendingChange: (pending: boolean) => void;
  titleRef?: RefObject<HTMLInputElement | null>;
  saveLabel: string;
  onSubmit: () => void;
  /** A failed save, directly above the action that repeats it. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <form
      className="chapter-form form-grid"
      aria-label={t('m5s3.chapter.formAria')}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="field-group">
        <label htmlFor="chapter-name">{t('common.title')}</label>
        <input
          ref={titleRef}
          id="chapter-name"
          name="title"
          required
          maxLength={200}
          placeholder={t('m5s3.chapter.titlePlaceholder')}
          className="chapter-form-title"
          value={draft.title}
          disabled={disabled}
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </div>
      <ChapterContextFields
        apis={apis}
        spaceId={spaceId}
        draft={draft}
        onChange={onChange}
        disabled={disabled}
        placeName={placeName}
        captureAdmission={captureAdmission}
        onPendingChange={onPlacePendingChange}
      />
      <div className="field-group">
        <label htmlFor="chapter-desc">{t('m5s3.common.description')}</label>
        <textarea
          id="chapter-desc"
          name="description"
          rows={4}
          placeholder={t('m5s3.chapter.descriptionPlaceholder')}
          value={draft.description}
          disabled={disabled}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </div>
      {children}
      <button
        type="submit"
        className="chapter-form-save"
        disabled={disabled || placePending || !draft.title.trim()}
      >
        {saveLabel}
      </button>
    </form>
  );
}

/** The same optional context and native date contract for capture and correction. */
function ChapterContextFields({
  apis,
  spaceId,
  draft,
  onChange,
  disabled,
  placeName,
  captureAdmission,
  onPendingChange,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  draft: ChapterDraft;
  onChange: (values: Partial<ChapterDraft>) => void;
  disabled: boolean;
  placeName?: string;
  captureAdmission: () => () => boolean;
  onPendingChange: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const [choosingPlace, setChoosingPlace] = useState(false);
  const [chosenName, setChosenName] = useState<string>();
  const [placePending, setPlacePending] = useState(false);
  const placeTrigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="chapter-form-period">
        <NativeDateField
          id="chapter-start"
          name="startOn"
          label={t('m5s3.chapter.startOn')}
          value={draft.startOn}
          onChange={(event) => onChange({ startOn: event.target.value })}
          disabled={disabled}
          openPickerOnClick
        />
        <NativeDateField
          id="chapter-end"
          name="endOn"
          label={t('m5s3.chapter.endOn')}
          value={draft.endOn}
          min={draft.startOn || undefined}
          onChange={(event) => onChange({ endOn: event.target.value })}
          disabled={disabled}
          openPickerOnClick
        />
      </div>
      <p className="field-help">{t('m5s3.chapter.diaryHint')}</p>
      <div className="chapter-place-choice">
        <button
          ref={placeTrigger}
          type="button"
          className="secondary"
          aria-haspopup="dialog"
          aria-expanded={choosingPlace}
          disabled={disabled}
          onClick={() => setChoosingPlace(true)}
        >
          <EimirIcon name="orte" />
          {draft.placeId
            ? (chosenName ?? placeName ?? t('m5s3.chapter.changePlace'))
            : t('m5s3.chapter.choosePlace')}
        </button>
        {draft.placeId ? (
          <button
            type="button"
            className="tertiary"
            disabled={disabled}
            onClick={() => {
              onChange({ placeId: '' });
              setChosenName(undefined);
            }}
          >
            {t('m5s3.chapter.removePlace')}
          </button>
        ) : null}
      </div>
      <ShortTaskSheet
        open={choosingPlace}
        title={t('m5s3.chapter.choosePlace')}
        restoreFocusRef={placeTrigger}
        isCloseBlocked={placePending}
        onClose={() => setChoosingPlace(false)}
      >
        <PlaceChoicePicker
          api={apis.places}
          spaceId={spaceId}
          queryKey={authorSummaryQueryKeys.placeOptions(spaceId)}
          offline={false}
          confirmSharedCreate
          captureAdmission={captureAdmission}
          onChoose={(place) => {
            onChange({ placeId: place.id });
            setChosenName(place.name);
            setPlacePending(false);
            onPendingChange(false);
            setChoosingPlace(false);
          }}
          onPendingChange={(pending) => {
            setPlacePending(pending);
            onPendingChange(pending);
          }}
        />
      </ShortTaskSheet>
    </>
  );
}
