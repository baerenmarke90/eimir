import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AttachmentsApi } from '../api/generated/apis/AttachmentsApi';
import {
  cleanPersonName,
  foldPersonText,
  MAX_MOMENT_PEOPLE,
  MAX_PERSON_NAME,
  type MomentPerson,
  momentPeopleOf,
  peopleQueryKeys,
  samePersonName,
} from '../client/momentPeople';
import { createPeopleApi } from '../client/peopleApi';
import { normalizeClientError } from '../client/problemDetails';
import { useTranslation } from '../i18n';
import { SearchField } from './CollapsibleSearch';
import { EimirIcon } from './EimirIcon';
import { ComposerTool } from './PageComposer';
import { PersonFace } from './PeopleOverview';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { UiState } from './UiState';
import './PlanningReference.css';
import './MomentPeopleField.css';

export function useMomentPeopleList({
  apiBaseUrl,
  accessToken,
  spaceId,
  enabled = true,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  enabled?: boolean;
}) {
  const api = useMemo(
    () => createPeopleApi(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  return useQuery({
    queryKey: peopleQueryKeys.list(spaceId),
    enabled,
    queryFn: async () => {
      try {
        return await api.listRelatedPersonsApiV1SpacesSpaceIdRelatedPersonsGet({
          spaceId,
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
}

/**
 * Who was there. One field searches and adds; a new person only exists once the
 * moment is saved, so an abandoned draft leaves nobody behind.
 */
export function MomentPeopleField({
  apiBaseUrl,
  accessToken,
  spaceId,
  attachmentsApi,
  value,
  onChange,
  disabled,
  toolHost,
  contextHost,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  attachmentsApi?: AttachmentsApi;
  value: readonly MomentPerson[];
  onChange: (people: MomentPerson[]) => void;
  disabled: boolean;
  toolHost: HTMLElement | null;
  contextHost: HTMLElement | null;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useMomentPeopleList({
    apiBaseUrl,
    accessToken,
    spaceId,
    enabled: open || value.length > 0,
  });
  const people = useMemo(
    () =>
      [...(list.data ?? [])].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, i18n.language, {
          numeric: true,
        }),
      ),
    [list.data, i18n.language],
  );
  // Someone the partner removed meanwhile cannot be saved, so they leave the
  // selection as soon as a fresh list says so.
  const fresh = list.isFetchedAfterMount && !list.isFetching && !list.error;
  useEffect(() => {
    if (!fresh || !list.data) return;
    const known = new Set(list.data.map((person) => person.id));
    const kept = value.filter((person) => !person.id || known.has(person.id));
    if (kept.length !== value.length) onChange(kept);
  }, [fresh, list.data, value, onChange]);

  const typed = cleanPersonName(query);
  const needle = foldPersonText(typed);
  const full = value.length >= MAX_MOMENT_PEOPLE;
  const matches = people.filter((person) =>
    foldPersonText(person.displayName).includes(needle),
  );
  const same = [
    ...people.map((person) => person.displayName),
    ...value.filter((person) => !person.id).map((person) => person.name),
  ].some((name) => samePersonName(name, typed));
  const isSelected = (personId: string) =>
    value.some((person) => person.id === personId);

  function toggle(person: { id: string; displayName: string }) {
    if (isSelected(person.id))
      onChange(value.filter((entry) => entry.id !== person.id));
    else if (!full)
      onChange([...value, { id: person.id, name: person.displayName }]);
    setQuery('');
  }
  function add() {
    if (!typed || full) return;
    onChange([...value, { name: typed }]);
    setAnnouncement(t('people.with.added', { name: typed }));
    setQuery('');
    field.current?.focus();
  }
  function confirm() {
    if (!typed) return;
    const existing = people.find((person) =>
      samePersonName(person.displayName, typed),
    );
    if (existing) {
      if (!isSelected(existing.id)) toggle(existing);
      else setQuery('');
    } else if (!same) add();
    else setQuery('');
  }

  const addRow =
    typed && !full ? (
      <button type="button" className="moment-people-add" onClick={add}>
        <span className="people-face" aria-hidden="true">
          <EimirIcon name="hinzufuegen" />
        </span>
        <span className="people-copy">
          <strong>
            {t(same ? 'people.with.addAnother' : 'people.with.addNew', {
              name: typed,
            })}
          </strong>
          <small>{t('people.with.nameIsEnough')}</small>
        </span>
      </button>
    ) : null;

  return (
    <>
      {toolHost
        ? createPortal(
            <ComposerTool
              icon="gemeinsam"
              label={t('people.with.tool')}
              active={value.length > 0}
              disabled={disabled}
              onClick={() => setOpen(true)}
            />,
            toolHost,
          )
        : null}
      {value.length && contextHost
        ? createPortal(
            <button
              type="button"
              className="tertiary composer-place-context"
              aria-label={t('people.with.edit', {
                names: value.map((person) => person.name).join(', '),
              })}
              disabled={disabled}
              onClick={() => setOpen(true)}
            >
              <EimirIcon name="gemeinsam" />
              <span>
                {value[0].name}
                {value.length > 1 ? ` +${value.length - 1}` : ''}
              </span>
            </button>,
            contextHost,
          )
        : null}
      <ShortTaskSheet
        ref={sheet}
        open={open}
        title={t('people.with.title')}
        onClose={() => {
          setOpen(false);
          setQuery('');
          setAnnouncement('');
        }}
        footer={
          <button type="button" onClick={() => sheet.current?.requestClose()}>
            {t('common.done')}
          </button>
        }
      >
        <div className="moment-people">
          <search
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.nativeEvent.isComposing ||
                event.target !== field.current
              )
                return;
              // The field stands inside the moment's own form.
              event.preventDefault();
              confirm();
            }}
          >
            <label className="sr-only" htmlFor={`${id}-name`}>
              {t('people.with.search')}
            </label>
            <SearchField
              id={`${id}-name`}
              inputRef={field}
              clearLabel={t('people.searchClear')}
              value={query}
              maxLength={MAX_PERSON_NAME}
              placeholder={t('people.with.search')}
              enterKeyHint="done"
              onChange={setQuery}
            />
          </search>
          <p className="sr-only" role="status">
            {announcement}
          </p>
          {value.length ? (
            <ul
              className="moment-people-chosen"
              aria-label={t('people.with.chosen')}
            >
              {value.map((person, index) => (
                // Two new people may share a name, so the position is part of the key.
                // biome-ignore lint/suspicious/noArrayIndexKey: names are not unique
                <li key={person.id ?? `${person.name}:${index}`}>
                  <button
                    type="button"
                    className="tertiary moment-people-chip"
                    aria-label={t('people.with.remove', { name: person.name })}
                    onClick={() => {
                      onChange(value.filter((_, other) => other !== index));
                      field.current?.focus();
                    }}
                  >
                    <span>
                      {person.id
                        ? person.name
                        : t('people.with.isNew', { name: person.name })}
                    </span>
                    <EimirIcon name="close" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {full ? (
            <p className="moment-people-hint" role="status">
              {t('people.with.full', { count: MAX_MOMENT_PEOPLE })}
            </p>
          ) : null}
          {same ? null : addRow}
          {list.isLoading ? (
            <UiState kind="loading" title={t('people.loading')} />
          ) : null}
          {list.error ? (
            <ProblemState
              error={list.error}
              onRetry={() => void list.refetch()}
            />
          ) : null}
          {matches.length ? (
            <ul
              className="moment-people-list"
              aria-label={t('people.listAria')}
            >
              {matches.map((person) => (
                <li key={person.id}>
                  <label className="moment-people-option">
                    <PersonFace
                      person={person}
                      attachmentsApi={attachmentsApi}
                      spaceId={spaceId}
                    />
                    <span className="people-copy">
                      <strong>{person.displayName}</strong>
                    </span>
                    <input
                      type="checkbox"
                      checked={isSelected(person.id)}
                      disabled={full && !isSelected(person.id)}
                      onChange={() => toggle(person)}
                    />
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {same ? addRow : null}
          {!typed && list.data?.length === 0 && !value.length ? (
            <p className="moment-people-hint">{t('people.with.empty')}</p>
          ) : null}
        </div>
      </ShortTaskSheet>
    </>
  );
}

/** The edit counterpart: saved links until touched, then a draft with its base. */
export function MomentPeopleEditField({
  savedIds,
  draft,
  onDraft,
  disabled,
  ...field
}: {
  savedIds: string[];
  draft: { value: MomentPerson[]; base: string[] } | null;
  onDraft: (draft: { value: MomentPerson[]; base: string[] }) => void;
} & Omit<Parameters<typeof MomentPeopleField>[0], 'value' | 'onChange'>) {
  const list = useMomentPeopleList({
    apiBaseUrl: field.apiBaseUrl,
    accessToken: field.accessToken,
    spaceId: field.spaceId,
    enabled: savedIds.length > 0,
  });
  return (
    <MomentPeopleField
      {...field}
      value={draft?.value ?? momentPeopleOf(savedIds, list.data ?? [])}
      onChange={(value) => onDraft({ value, base: draft?.base ?? savedIds })}
      // Without the names nothing may be replaced.
      disabled={disabled || Boolean(savedIds.length && !list.data)}
    />
  );
}

export function isPersonGone(error: unknown): boolean {
  return (
    (error as { code?: unknown } | null)?.code === 'RELATED_PERSON_NOT_FOUND'
  );
}

/** Someone was removed meanwhile: the field drops them once the list is fresh. */
export function refreshGonePeople(
  client: QueryClient,
  spaceId: string,
  error: unknown,
) {
  void normalizeClientError(error).then((problem) => {
    if (isPersonGone(problem))
      return client.invalidateQueries({
        queryKey: peopleQueryKeys.list(spaceId),
      });
  });
}
