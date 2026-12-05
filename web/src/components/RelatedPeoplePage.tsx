import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AttachmentsApi } from '../api/generated/apis/AttachmentsApi';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { PersonRelationship } from '../api/generated/models/PersonRelationship';
import { RelatedPersonDeletePolicy } from '../api/generated/models/RelatedPersonDeletePolicy';
import type { RelatedPersonFields } from '../api/generated/models/RelatedPersonFields';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import { assertOnlineWrite } from '../client/connectivity';
import { invalidateDashboard } from '../client/dashboardQueries';
import {
  type DeleteFocusTarget,
  deleteFocusTarget,
} from '../client/deleteFocusTarget';
import { useLeaveDeletedEntries, useReturnTo } from '../client/historyEntries';
import { orderedPeople } from '../client/peopleOverview';
import { normalizeClientError } from '../client/problemDetails';
import {
  canConfirmRelatedPersonDelete,
  INITIAL_RELATED_PERSON_DELETE_CHOICE,
  type RelatedPersonDeleteChoice,
  type RelatedPersonDeletePolicyValue,
  relatedPersonDeleteReducer,
} from '../client/relatedPersonDelete';
import {
  settleEditorHistory,
  useEditorHistoryEntry,
} from '../client/useEditorHistoryEntry';
import { useRelatedPersonAvatarUrl } from '../client/useRelatedPersonAvatarUrl';
import { usePartnerText } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import { AddActionLink } from './AddAction';
import { AvatarPhoto } from './AvatarPhoto';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { NoteSheet } from './NoteSheet';
import { PageHeader } from './PageHeader';
import { PeopleOverview } from './PeopleOverview';
import { PersonFacts } from './PersonFacts';
import { PersonMomentPicker } from './PersonMomentPicker';
import { PersonMoments } from './PersonMoments';
import { ProblemState } from './ProblemState';
import { RelatedPersonEditorSheet } from './RelatedPersonEditorSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { BackSlotHost, TaskBackLink } from './TaskBackButton';
import { UiState } from './UiState';
import { containModalTabFocus, useModalLifecycle } from './useModalLifecycle';
import './RelatedPeoplePage.css';
import './PeopleProfiles.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

function PersonPhoto({
  person,
  attachmentsApi,
  spaceId,
  large = false,
}: {
  person: RelatedPersonView;
  attachmentsApi?: AttachmentsApi;
  spaceId: string;
  large?: boolean;
}) {
  const { avatarUrl } = useRelatedPersonAvatarUrl(
    attachmentsApi,
    spaceId,
    person.avatarAttachmentId,
    person.visibility === ContentVisibility.SHARED,
  );
  return (
    <AvatarPhoto
      name={person.displayName}
      url={avatarUrl}
      identity={`${spaceId}:person:${person.id}:${person.avatarAttachmentId}`}
      large={large}
    />
  );
}

export function DeleteRelatedPersonDialogContent({
  person,
  pending,
  error,
  choice,
  onSelectPolicy,
  onCascadeConfirmed,
  onCancel,
  onDelete,
  dialogRef,
  cancelButtonRef,
  onKeyDown,
}: {
  person: RelatedPersonView;
  pending: boolean;
  error: Error | null;
  choice: RelatedPersonDeleteChoice;
  onSelectPolicy: (policy: RelatedPersonDeletePolicyValue) => void;
  onCascadeConfirmed: (confirmed: boolean) => void;
  onCancel: () => void;
  onDelete: (policy: RelatedPersonDeletePolicyValue) => void;
  dialogRef?: RefObject<HTMLElement | null>;
  cancelButtonRef?: RefObject<HTMLButtonElement | null>;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  const canDelete = canConfirmRelatedPersonDelete(choice);

  return (
    <section
      ref={dialogRef}
      className="modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="related-person-delete-title"
      aria-describedby="related-person-delete-description related-person-delete-privacy"
      onKeyDown={onKeyDown}
    >
      <h2 id="related-person-delete-title">{t('people.deleteTitle')}</h2>
      <p id="related-person-delete-description">
        {t('people.deleteBody', { name: person.displayName })}
      </p>
      <p id="related-person-delete-privacy" className="field-help">
        {partnerText('people.deletePrivacyNote')}
      </p>

      <fieldset className="form-grid">
        <legend>{t('people.deletePolicyLegend')}</legend>
        <label className="choice-card">
          <input
            type="radio"
            name="deletePolicy"
            value={RelatedPersonDeletePolicy.preserve}
            checked={choice.policy === RelatedPersonDeletePolicy.preserve}
            onChange={() => onSelectPolicy(RelatedPersonDeletePolicy.preserve)}
          />
          <span>
            <strong>{t('people.deletePreserveTitle')}</strong>
            <small>{t('people.deletePreserveBody')}</small>
          </span>
        </label>
        <label className="choice-card choice-card-danger">
          <input
            type="radio"
            name="deletePolicy"
            value={RelatedPersonDeletePolicy.cascade}
            checked={choice.policy === RelatedPersonDeletePolicy.cascade}
            onChange={() => onSelectPolicy(RelatedPersonDeletePolicy.cascade)}
          />
          <span>
            <strong>{t('people.deleteCascadeTitle')}</strong>
            <small>{t('people.deleteCascadeBody')}</small>
          </span>
        </label>
      </fieldset>

      {choice.policy === RelatedPersonDeletePolicy.cascade ? (
        <div className="inline-message inline-message-danger" role="alert">
          <strong>{t('people.deleteCascadeWarningTitle')}</strong>
          <span>{t('people.deleteCascadeWarningBody')}</span>
          <label className="choice-row">
            <input
              type="checkbox"
              checked={choice.cascadeConfirmed}
              onChange={(event) =>
                onCascadeConfirmed(event.currentTarget.checked)
              }
            />
            <span>{t('people.deleteCascadeConfirm')}</span>
          </label>
        </div>
      ) : null}

      {error ? <ProblemState error={error} /> : null}

      <div className="form-actions">
        <button
          ref={cancelButtonRef}
          type="button"
          className="secondary"
          onClick={onCancel}
          disabled={pending}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className={
            choice.policy === RelatedPersonDeletePolicy.cascade
              ? 'danger'
              : undefined
          }
          disabled={!canDelete || pending}
          onClick={() => {
            if (choice.policy && canDelete) onDelete(choice.policy);
          }}
        >
          {pending ? t('common.deleting') : t('people.deleteConfirm')}
        </button>
      </div>
    </section>
  );
}

function DeleteRelatedPersonDialog({
  person,
  pending,
  error,
  onCancel,
  onDelete,
}: {
  person: RelatedPersonView;
  pending: boolean;
  error: Error | null;
  onCancel: () => void;
  onDelete: (policy: RelatedPersonDeletePolicyValue) => void;
}) {
  const [choice, dispatch] = useReducer(
    relatedPersonDeleteReducer,
    INITIAL_RELATED_PERSON_DELETE_CHOICE,
  );
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useModalLifecycle({
    active: true,
    initialFocusRef: cancelButtonRef,
  });
  // System Back cancels like the Cancel button; a running delete keeps it open.
  useEditorHistoryEntry({
    isDirty: false,
    isCloseBlocked: pending,
    onClose: onCancel,
    onDiscardRequested: onCancel,
  });

  function handleDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && !pending) {
      event.preventDefault();
      onCancel();
      return;
    }
    containModalTabFocus(event, dialogRef.current);
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <DeleteRelatedPersonDialogContent
        person={person}
        pending={pending}
        error={error}
        choice={choice}
        onSelectPolicy={(policy) => dispatch({ type: 'select', policy })}
        onCascadeConfirmed={(confirmed) =>
          dispatch({ type: 'confirmCascade', confirmed })
        }
        onCancel={onCancel}
        onDelete={onDelete}
        dialogRef={dialogRef}
        cancelButtonRef={cancelButtonRef}
        onKeyDown={handleDialogKeyDown}
      />
    </div>
  );
}

/**
 * The search text lives in memory only, never in the URL or history state. It
 * returns with the same list entry or the Back control of a profile.
 */
let lastSearch: { spaceId: string; key: string; query: string } | null = null;

function keptQuery(spaceId: string, key: string, returning: boolean): string {
  return lastSearch?.spaceId === spaceId &&
    (returning || lastSearch.key === key)
    ? lastSearch.query
    : '';
}

export function RelatedPeoplePage({
  peopleApi,
  spaceId,
  apiBaseUrl,
  accessToken,
  attachmentsApi,
  currentAccountId,
}: {
  peopleApi: PeopleApi;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
  attachmentsApi?: AttachmentsApi;
  currentAccountId?: string;
}) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const returnToParent = useReturnTo();
  const leaveDeleted = useLeaveDeletedEntries();
  const queryClient = useQueryClient();
  const parts = location.pathname
    .slice('/more/people'.length)
    .split('/')
    .filter(Boolean);
  const creating = parts[0] === 'new';
  const personId = creating ? null : (parts[0] ?? null);
  const editing = creating || parts[1] === 'edit';
  const [deleteTarget, setDeleteTarget] = useState<RelatedPersonView | null>(
    null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const [pendingFocus, setPendingFocus] = useState<DeleteFocusTarget | null>(
    null,
  );
  const listKey = ['related-people', spaceId];
  const origin = (
    location.state as {
      peopleOrigin?: {
        to?: string;
        scrollY?: number;
        selectedId?: string;
        focusCreate?: boolean;
      };
    } | null
  )?.peopleOrigin;
  const returnTo =
    origin?.to === '/plan#dates' || origin?.to?.startsWith('/story/')
      ? origin.to
      : '/more/people';
  const personPath = (id: string) => `/more/people/${encodeURIComponent(id)}`;
  const originState = {
    peopleOrigin: origin ?? { to: '/more/people', scrollY: window.scrollY },
  };
  const peopleQuery = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      try {
        return await peopleApi.listRelatedPersonsApiV1SpacesSpaceIdRelatedPersonsGet(
          { spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
  const detailQuery = useQuery({
    queryKey: ['related-person', spaceId, personId],
    enabled: Boolean(personId),
    initialData: () => peopleQuery.data?.find((p) => p.id === personId),
    queryFn: async () => {
      if (!personId) throw new Error('Missing person');
      try {
        return await peopleApi.getRelatedPersonApiV1SpacesSpaceIdRelatedPersonsPersonIdGet(
          { spaceId, personId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
  const person = detailQuery.data;
  const save = useMutation({
    mutationFn: async (fields: RelatedPersonFields) => {
      try {
        if (person && !creating)
          return await peopleApi.updateRelatedPersonApiV1SpacesSpaceIdRelatedPersonsPersonIdPut(
            {
              personId: person.id,
              spaceId,
              ifMatch: String(person.version),
              relatedPersonFields: fields,
            },
          );
        return await peopleApi.createRelatedPersonApiV1SpacesSpaceIdRelatedPersonsPost(
          { spaceId, relatedPersonFields: fields },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(['related-person', spaceId, saved.id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: listKey }),
        invalidateDashboard(queryClient, spaceId),
      ]);
    },
  });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteSaved, setNoteSaved] = useState<string | null>(null);
  const noteMutation = useMutation({
    networkMode: 'always',
    mutationFn: async ({
      person,
      note,
    }: {
      person: RelatedPersonView;
      note: string | null;
    }) => {
      try {
        assertOnlineWrite();
        return await peopleApi.updateRelatedPersonApiV1SpacesSpaceIdRelatedPersonsPersonIdPut(
          {
            personId: person.id,
            spaceId,
            ifMatch: String(person.version),
            // The write replaces the whole person, so everything else is kept.
            relatedPersonFields: {
              displayName: person.displayName,
              relationship: person.relationship,
              visibility: person.visibility,
              birthday: person.birthday,
              birthdayYearKnown: person.birthdayYearKnown,
              showBirthdayOnDashboard: person.showBirthdayOnDashboard,
              avatarAttachmentId: person.avatarAttachmentId,
              note: note ?? '',
            },
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: () => setNoteSaved(null),
    onSuccess: async (saved) => {
      queryClient.setQueryData(['related-person', spaceId, saved.id], saved);
      setNoteOpen(false);
      setNoteSaved(saved.id);
      await queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
  const remove = useMutation({
    mutationFn: async (policy: RelatedPersonDeletePolicyValue) => {
      if (!deleteTarget) return;
      try {
        await peopleApi.deleteRelatedPersonApiV1SpacesSpaceIdRelatedPersonsPersonIdDelete(
          {
            spaceId,
            personId: deleteTarget.id,
            ifMatch: String(deleteTarget.version),
            deletePolicy: policy,
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async () => {
      const deletedId = deleteTarget?.id;
      if (deleteTarget)
        setPendingFocus(
          deleteFocusTarget(
            orderedPeople(peopleQuery.data ?? [], i18n.language),
            deleteTarget.id,
          ),
        );
      setDeleteTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: listKey }),
        queryClient.invalidateQueries({
          queryKey: ['important-dates', spaceId],
        }),
        invalidateDashboard(queryClient, spaceId),
      ]);
      // The closed dialog removes its history entry; leave only after that.
      await settleEditorHistory();
      if (deletedId) leaveDeleted(personPath(deletedId), '/more/people');
      else navigate('/more/people', { replace: true });
    },
  });
  useEffect(() => {
    if (personId || editing || peopleQuery.isFetching) return;
    const frame = requestAnimationFrame(() => {
      if (
        typeof origin?.scrollY === 'number' &&
        Number.isFinite(origin.scrollY)
      )
        window.scrollTo({
          top: Math.max(0, origin.scrollY),
          behavior: 'instant',
        });
      const selectedId =
        pendingFocus?.kind === 'item' ? pendingFocus.id : origin?.selectedId;
      const selector =
        pendingFocus?.kind === 'create' || (!selectedId && origin?.focusCreate)
          ? '#people-add-person'
          : selectedId
            ? `[data-person-link="${CSS.escape(selectedId)}"]`
            : null;
      if (selector)
        document
          .querySelector<HTMLElement>(selector)
          ?.focus({ preventScroll: true });
      setPendingFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    personId,
    editing,
    peopleQuery.isFetching,
    origin?.scrollY,
    origin?.selectedId,
    origin?.focusCreate,
    pendingFocus,
  ]);

  if (editing && (creating || person))
    return (
      <RelatedPersonEditorSheet
        key={personId ?? 'new'}
        person={creating ? null : (person ?? null)}
        pending={save.isPending}
        error={save.error}
        spaceId={spaceId}
        apiBaseUrl={apiBaseUrl}
        accessToken={accessToken}
        accountId={currentAccountId}
        attachmentsApi={attachmentsApi}
        onCancel={() =>
          returnToParent(
            creating
              ? '/more/people'
              : personPath(personId ?? person?.id ?? ''),
            // The list restores focus and scroll from this origin state.
            { restoredState: originState },
          )
        }
        onSubmit={(fields) => save.mutateAsync(fields)}
        onSaved={(saved) =>
          creating
            ? navigate(personPath(saved.id), {
                replace: true,
                state: { ...originState, personSaved: true },
              })
            : returnToParent(personPath(saved.id), {
                restoredState: { ...originState, personSaved: true },
              })
        }
      />
    );
  if (personId)
    return (
      <div className="page page-reading people-profile">
        <TaskBackLink to={returnTo} state={originState} />
        {detailQuery.isLoading ? (
          <UiState kind="loading" title={t('people.loading')} />
        ) : null}
        {detailQuery.error ? (
          <ProblemState
            error={detailQuery.error}
            onRetry={() => void detailQuery.refetch()}
          />
        ) : null}
        {person ? (
          <>
            {/* One named item: Back, type label and actions share the row (#1907 C4). */}
            <div className="page-heading-item-row people-profile-item-row">
              <BackSlotHost />
              <p className="page-heading-item-label">{t('people.itemLabel')}</p>
              <div className="page-heading-item-action people-profile-actions">
                <ItemMenuTrigger
                  triggerRef={menuTrigger}
                  label={t('people.menuLabel', { name: person.displayName })}
                  open={menuOpen}
                  onOpen={() => setMenuOpen(true)}
                />
              </div>
            </div>
            <div className="people-profile-hero">
              <PersonPhoto
                person={person}
                attachmentsApi={attachmentsApi}
                spaceId={spaceId}
                large
              />
              <div>
                <h1>{person.displayName}</h1>
                {person.relationship === PersonRelationship.OTHER ? null : (
                  <p>{t(`people.relationship.${person.relationship}`)}</p>
                )}
              </div>
            </div>
            {noteSaved === person.id ||
            (location.state as { personSaved?: boolean } | null)
              ?.personSaved ? (
              <p className="people-saved" role="status">
                {t('people.updated')}
              </p>
            ) : null}
            <PersonFacts
              person={person}
              peopleApi={peopleApi}
              spaceId={spaceId}
              origin={personPath(person.id)}
            >
              <PersonMoments
                personId={person.id}
                peopleApi={peopleApi}
                spaceId={spaceId}
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
              />
            </PersonFacts>
            <ItemMenuSheet
              open={menuOpen}
              title={person.displayName}
              restoreFocusRef={menuTrigger}
              sheetRef={menuSheet}
              onClose={() => setMenuOpen(false)}
            >
              <ItemMenuOption
                icon="pen"
                title={t('common.edit')}
                onClick={() =>
                  leaveItemMenu(
                    menuSheet,
                    () =>
                      void navigate(`${personPath(person.id)}/edit`, {
                        state: originState,
                      }),
                    () => setMenuOpen(false),
                  )
                }
              />
              {accessToken && apiBaseUrl !== undefined ? (
                <ItemMenuOption
                  icon="erinnerungen"
                  title={t('m5s3.relations.addLabel')}
                  onClick={() =>
                    leaveItemMenu(
                      menuSheet,
                      () => setPickerOpen(true),
                      () => setMenuOpen(false),
                    )
                  }
                />
              ) : null}
              <ItemMenuOption
                icon="notes"
                title={t(person.note ? 'people.editNote' : 'people.addNote')}
                onClick={() =>
                  leaveItemMenu(
                    menuSheet,
                    () => {
                      noteMutation.reset();
                      setNoteOpen(true);
                    },
                    () => setMenuOpen(false),
                  )
                }
              />
              {person.birthday ? null : (
                <ItemMenuOption
                  icon="geburtstag"
                  title={t('people.addBirthday')}
                  onClick={() =>
                    leaveItemMenu(
                      menuSheet,
                      () =>
                        void navigate(`${personPath(person.id)}/edit`, {
                          state: originState,
                        }),
                      () => setMenuOpen(false),
                    )
                  }
                />
              )}
              <ItemMenuOption
                icon="trash"
                danger
                title={t('people.lifecycleTitle')}
                onClick={() => {
                  setMenuOpen(false);
                  setDeleteTarget(person);
                  remove.reset();
                }}
              />
            </ItemMenuSheet>
            {accessToken && apiBaseUrl !== undefined ? (
              <PersonMomentPicker
                key={person.id}
                open={pickerOpen}
                personId={person.id}
                name={person.displayName}
                peopleApi={peopleApi}
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                spaceId={spaceId}
                restoreFocusRef={menuTrigger}
                onClose={() => setPickerOpen(false)}
              />
            ) : null}
            <NoteSheet
              open={noteOpen}
              title={t('people.noteTitle')}
              placeholder={t('people.notePlaceholder')}
              maxLength={2000}
              note={person.note ?? null}
              isPending={noteMutation.isPending}
              error={noteMutation.error}
              restoreFocusRef={menuTrigger}
              onSave={(note) => noteMutation.mutate({ person, note })}
              onClose={() => setNoteOpen(false)}
            />
          </>
        ) : null}
        {deleteTarget ? (
          <DeleteRelatedPersonDialog
            person={deleteTarget}
            pending={remove.isPending}
            error={remove.error}
            onCancel={() => setDeleteTarget(null)}
            onDelete={(policy) => remove.mutate(policy)}
          />
        ) : null}
      </div>
    );
  return (
    <div className="page people-overview">
      <PageHeader
        className="content-overview-heading"
        title={t('people.title')}
        action={
          <AddActionLink
            floating
            label={t('people.addPersonAction')}
            id="people-add-person"
            to="/more/people/new"
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              lastSearch = null;
              void navigate('/more/people/new', {
                state: {
                  peopleOrigin: {
                    to: '/more/people',
                    scrollY: window.scrollY,
                    focusCreate: true,
                  },
                },
              });
            }}
          />
        }
      />
      <FirstVisitTipSlot tip="people" />
      {peopleQuery.isLoading ? (
        <UiState kind="loading" title={t('people.loading')} />
      ) : null}
      {peopleQuery.error ? (
        <ProblemState
          error={peopleQuery.error}
          onRetry={() => void peopleQuery.refetch()}
        />
      ) : null}
      {peopleQuery.data?.length === 0 ? (
        <UiState
          kind="empty"
          title={t('people.emptyTitle')}
          body={t('people.emptyBody')}
        />
      ) : null}
      {peopleQuery.data?.length ? (
        <PeopleOverview
          people={peopleQuery.data}
          peopleApi={peopleApi}
          attachmentsApi={attachmentsApi}
          spaceId={spaceId}
          initialQuery={keptQuery(spaceId, location.key, Boolean(origin))}
          onQueryChange={(query) => {
            lastSearch = { spaceId, key: location.key, query };
          }}
          personPath={personPath}
          onOpen={(id, selectedId) =>
            void navigate(personPath(id), {
              state: {
                peopleOrigin: {
                  to: '/more/people',
                  scrollY: window.scrollY,
                  selectedId,
                },
              },
            })
          }
        />
      ) : null}
    </div>
  );
}
