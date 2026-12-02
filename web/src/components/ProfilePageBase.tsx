import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { PreferenceCategory } from '../api/generated/models/PreferenceCategory';
import { PreferenceSentiment } from '../api/generated/models/PreferenceSentiment';
import type { ProfilePreferenceView } from '../api/generated/models/ProfilePreferenceView';
import { ProfileVisibility } from '../api/generated/models/ProfileVisibility';
import { Configuration } from '../client/apiConfiguration';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { ProfilesApi } from '../client/mediaApis';
import { usePartnerNickname } from '../client/partnerNickname';
import { normalizeClientError } from '../client/problemDetails';
import {
  CATEGORIES,
  type ProfilePreferenceDraft,
  profilePreferenceCreateFromDraft,
  profilePreferenceUpdateFromDraft,
  SENTIMENTS,
} from '../client/profilePreferenceDraft';
import { useEditorHistoryEntry } from '../client/useEditorHistoryEntry';
import { usePartnerText } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import { useOverlayPresence } from '../motion/presence';
import { AddActionButton } from './AddAction';
import { DestinationIcon } from './DestinationIcon';
import { PartnerIdentityPanel } from './PartnerIdentityPanel';
import { ProblemState } from './ProblemState';
import { ProfileFacts } from './ProfileFacts';
import { UiState } from './UiState';
import { containModalTabFocus, useModalLifecycle } from './useModalLifecycle';

type PreferenceVisibility =
  | typeof ProfileVisibility.SELF_PROFILE
  | typeof ProfileVisibility.PRIVATE_PARTNER_NOTE;

/** Viewport-safe and accessible modal dialog for creating and editing preferences or private notes. */
export function PreferenceDialog({
  isOpen,
  preference,
  privateNote,
  pending,
  deletePending,
  onCancel,
  onSubmit,
  onDelete,
  error,
  deleteError,
  restoreFocusRef,
}: {
  isOpen: boolean;
  preference: ProfilePreferenceView | null;
  privateNote: boolean;
  pending: boolean;
  deletePending: boolean;
  onCancel: () => void;
  onSubmit: (draft: ProfilePreferenceDraft) => void;
  onDelete?: () => void;
  error?: unknown;
  deleteError?: unknown;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const privacyNoticeId = useId();
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLSelectElement>(null);
  const renderedPreferenceRef = useRef(preference);
  if (isOpen) renderedPreferenceRef.current = preference;
  const renderedPreference = renderedPreferenceRef.current;
  const { present, presenceState, completeExit } = useOverlayPresence(isOpen);
  // System Back closes the dialog instead of leaving the profile; a pending
  // save or delete keeps it open, as the close button does not apply then.
  useEditorHistoryEntry({
    isActive: isOpen,
    isDirty: false,
    isCloseBlocked: pending || deletePending,
    onClose: onCancel,
    onDiscardRequested: onCancel,
  });

  useModalLifecycle({
    active: present,
    initialFocusRef: firstInputRef,
    restoreFocusRef,
    restoreFocus: Boolean(restoreFocusRef),
    deferRestoreFocus: true,
  });

  // Keyboard navigation: Escape closes only the active intent, while focus
  // containment remains in force until presentation presence actually ends.
  useEffect(() => {
    if (!present) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) {
        onCancel();
        return;
      }
      containModalTabFocus(e, dialogRef.current, {
        wrapFromOutside: true,
      });
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel, present]);

  // Backdrop dismissal remains pointer-owned; Escape is the keyboard
  // equivalent, so the presentation container itself is not a fake button.
  useEffect(() => {
    if (!present) return;
    const backdrop = backdropRef.current;
    if (!backdrop) return;
    function handleBackdropClick(event: MouseEvent) {
      if (isOpen && event.target === backdrop) onCancel();
    }
    backdrop.addEventListener('click', handleBackdropClick);
    return () => backdrop.removeEventListener('click', handleBackdropClick);
  }, [isOpen, onCancel, present]);

  if (!present) return null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSubmit({
      category: String(
        form.get('category'),
      ) as ProfilePreferenceDraft['category'],
      sentiment: String(
        form.get('sentiment'),
      ) as ProfilePreferenceDraft['sentiment'],
      topic: String(form.get('topic') || ''),
      value: String(form.get('value') || ''),
    });
  }

  return (
    <div
      ref={backdropRef}
      className="preference-modal-backdrop"
      data-presence={presenceState}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="preference-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pref-dialog-heading"
        aria-describedby={privateNote ? privacyNoticeId : undefined}
        onAnimationEnd={(event) => {
          if (
            event.target !== event.currentTarget ||
            presenceState !== 'exiting'
          )
            return;
          completeExit();
        }}
      >
        <div className="preference-modal-header">
          <h3 id="pref-dialog-heading" tabIndex={-1}>
            {renderedPreference
              ? privateNote
                ? t('profiles.noteEditTitle')
                : t('profiles.preferenceEditTitle')
              : privateNote
                ? t('profiles.noteCreateTitle')
                : t('profiles.preferenceCreateTitle')}
          </h3>
          <button
            type="button"
            className="preference-modal-close-btn"
            onClick={onCancel}
            aria-label={t('common.cancel')}
          >
            ✕
          </button>
        </div>

        <form
          key={renderedPreference?.id ?? 'new'}
          className="form-grid"
          onSubmit={submit}
        >
          {privateNote ? (
            <PrivatePartnerNotesPrivacyNotice id={privacyNoticeId} />
          ) : null}
          <div className="field-group">
            <label
              htmlFor={`preference-category-${privateNote ? 'private' : 'self'}`}
            >
              {t('profiles.categoryLabel')}
            </label>
            <select
              ref={firstInputRef}
              id={`preference-category-${privateNote ? 'private' : 'self'}`}
              name="category"
              defaultValue={
                renderedPreference?.category ?? PreferenceCategory.OTHER
              }
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(`profiles.category.${category}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label
              htmlFor={`preference-sentiment-${privateNote ? 'private' : 'self'}`}
            >
              {t('profiles.sentimentLabel')}
            </label>
            <select
              id={`preference-sentiment-${privateNote ? 'private' : 'self'}`}
              name="sentiment"
              defaultValue={
                renderedPreference?.sentiment ?? PreferenceSentiment.LIKE
              }
            >
              {SENTIMENTS.map((sentiment) => (
                <option key={sentiment} value={sentiment}>
                  {t(`profiles.sentiment.${sentiment}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label
              htmlFor={`preference-topic-${privateNote ? 'private' : 'self'}`}
            >
              {t('profiles.topicLabel')}
            </label>
            <input
              id={`preference-topic-${privateNote ? 'private' : 'self'}`}
              name="topic"
              required
              maxLength={120}
              defaultValue={renderedPreference?.topic ?? ''}
              placeholder={
                privateNote
                  ? t('profiles.noteTopicPlaceholder')
                  : t('profiles.topicPlaceholder')
              }
            />
          </div>

          <div className="field-group">
            <label
              htmlFor={`preference-value-${privateNote ? 'private' : 'self'}`}
            >
              {t('profiles.valueLabel')}
            </label>
            <textarea
              id={`preference-value-${privateNote ? 'private' : 'self'}`}
              name="value"
              required
              rows={3}
              maxLength={500}
              defaultValue={renderedPreference?.value ?? ''}
              placeholder={
                privateNote
                  ? t('profiles.noteValuePlaceholder')
                  : t('profiles.valuePlaceholder')
              }
            />
          </div>

          {error ? <ProblemState error={error} /> : null}
          {deleteError ? <ProblemState error={deleteError} /> : null}

          <div className="preference-modal-actions">
            {renderedPreference && onDelete ? (
              <button
                type="button"
                className="tertiary compact-action preference-delete-btn"
                onClick={onDelete}
                disabled={pending || deletePending}
              >
                {deletePending ? t('common.deleting') : t('common.delete')}
              </button>
            ) : null}

            <div className="preference-modal-submit-row">
              <button
                type="button"
                className="secondary"
                onClick={onCancel}
                disabled={pending || deletePending}
              >
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={pending || deletePending}>
                {pending
                  ? t('common.saving')
                  : renderedPreference
                    ? t('profiles.saveChanges')
                    : t('profiles.create')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PreferenceManager({
  profilesApi,
  spaceId,
  accountId,
  visibility,
  items,
  title,
  intro,
  emptyTitle,
  emptyBody,
  floatingAdd = false,
  showAddButton = true,
  addRequest = 0,
  facts,
}: {
  profilesApi: ProfilesApi;
  spaceId: string;
  accountId: string;
  visibility: PreferenceVisibility;
  items: ProfilePreferenceView[];
  title: string;
  intro: string;
  emptyTitle: string;
  emptyBody: string;
  floatingAdd?: boolean;
  /** False when the page offers adding from its own actions menu. */
  showAddButton?: boolean;
  /** Raised by that menu: opens the add dialog once per change. */
  addRequest?: number;
  /** What stands above the preferences. */
  facts?: ReactNode;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ProfilePreferenceView | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);

  const privateNote = visibility === ProfileVisibility.PRIVATE_PARTNER_NOTE;
  const triggerButtonLabel = privateNote
    ? t('profiles.addNoteShort')
    : t('profiles.addPreferenceShort');

  const handledAddRequest = useRef(0);
  useEffect(() => {
    if (addRequest === handledAddRequest.current) return;
    handledAddRequest.current = addRequest;
    triggerElementRef.current = null;
    setEditing(null);
    setDialogOpen(true);
    setSavedMessage(null);
  }, [addRequest]);

  function closeDialog() {
    setDialogOpen(false);
    setEditing(null);
    saveMutation.reset();
    deleteMutation.reset();
  }

  const saveMutation = useMutation({
    mutationFn: async (draft: ProfilePreferenceDraft) => {
      try {
        if (editing) {
          return await profilesApi.updateProfilePreferenceApiV1SpacesSpaceIdProfilePreferencesPreferenceIdPut(
            {
              preferenceId: editing.id,
              spaceId,
              ifMatch: String(editing.version),
              profilePreferenceUpdate: profilePreferenceUpdateFromDraft(draft),
            },
          );
        }
        return await profilesApi.createProfilePreferenceApiV1SpacesSpaceIdProfilePreferencesPost(
          {
            spaceId,
            profilePreferenceCreate: profilePreferenceCreateFromDraft(
              draft,
              accountId,
              visibility,
            ),
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async () => {
      setSavedMessage(editing ? t('profiles.updated') : t('profiles.created'));
      closeDialog();
      await queryClient.invalidateQueries({
        queryKey: ['profile-preferences', spaceId],
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (target: ProfilePreferenceView) => {
      try {
        await profilesApi.deleteProfilePreferenceApiV1SpacesSpaceIdProfilePreferencesPreferenceIdDelete(
          {
            preferenceId: target.id,
            spaceId,
            ifMatch: String(target.version),
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async () => {
      setSavedMessage(t('profiles.deleted'));
      closeDialog();
      await queryClient.invalidateQueries({
        queryKey: ['profile-preferences', spaceId],
      });
    },
  });

  const groupedCategories = useMemo(() => {
    const map = new Map<PreferenceCategory, ProfilePreferenceView[]>();
    for (const item of items) {
      const existing = map.get(item.category) ?? [];
      existing.push(item);
      map.set(item.category, existing);
    }
    return CATEGORIES.map((cat) => [cat, map.get(cat) ?? []] as const).filter(
      ([, catItems]) => catItems.length > 0,
    );
  }, [items]);

  return (
    <section
      className={`layout-panel profile-section profile-preferences-panel ${privateNote ? 'private-partner-notes-panel' : ''}`}
      aria-labelledby={`profile-manager-${visibility}`}
    >
      <div className="profile-preferences-header">
        <div>
          <h2 id={`profile-manager-${visibility}`}>{title}</h2>
          {intro ? <p className="profile-section-intro">{intro}</p> : null}
        </div>
        {showAddButton ? (
          <AddActionButton
            floating={floatingAdd}
            label={triggerButtonLabel}
            aria-haspopup="dialog"
            onClick={(e) => {
              triggerElementRef.current = e.currentTarget;
              setEditing(null);
              setDialogOpen(true);
              saveMutation.reset();
              deleteMutation.reset();
            }}
          />
        ) : null}
      </div>

      {facts}

      {savedMessage ? (
        <div className="inline-message inline-message-success" role="status">
          <span>{savedMessage}</span>
        </div>
      ) : null}

      {items.length === 0 ? (
        <UiState kind="empty" title={emptyTitle} body={emptyBody} />
      ) : (
        <div className="profile-preferences-groups">
          {groupedCategories.map(([category, catItems]) => (
            <div key={category} className="profile-preference-category-group">
              <h3 className="profile-preference-category-heading">
                {t(`profiles.category.${category}`)}
              </h3>
              <div className="profile-preference-chips">
                {catItems.map((pref) => {
                  const sentimentIcon =
                    pref.sentiment === PreferenceSentiment.LOVE
                      ? '♥'
                      : pref.sentiment === PreferenceSentiment.LIKE
                        ? '👍'
                        : pref.sentiment === PreferenceSentiment.DISLIKE
                          ? '👎'
                          : pref.sentiment === PreferenceSentiment.AVOID
                            ? '✕'
                            : '•';
                  return (
                    <button
                      key={pref.id}
                      type="button"
                      className="profile-preference-chip eimir-motion-lift"
                      onClick={(e) => {
                        triggerElementRef.current = e.currentTarget;
                        setEditing(pref);
                        setDialogOpen(true);
                        saveMutation.reset();
                        deleteMutation.reset();
                      }}
                    >
                      <span
                        className="profile-preference-chip-sentiment"
                        data-sentiment={pref.sentiment}
                        aria-hidden="true"
                      >
                        {sentimentIcon}
                      </span>
                      <span className="profile-preference-chip-topic">
                        {pref.topic}
                      </span>
                      <span className="profile-preference-chip-value">
                        {pref.value}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <PreferenceDialog
        isOpen={dialogOpen}
        preference={editing}
        privateNote={privateNote}
        pending={saveMutation.isPending}
        deletePending={deleteMutation.isPending}
        onCancel={closeDialog}
        onSubmit={(draft) => {
          setSavedMessage(null);
          saveMutation.mutate(draft);
        }}
        onDelete={
          editing
            ? () => {
                setSavedMessage(null);
                deleteMutation.mutate(editing);
              }
            : undefined
        }
        error={saveMutation.error}
        deleteError={deleteMutation.error}
        restoreFocusRef={triggerElementRef}
      />
    </section>
  );
}

/** Own profile preferences section (+ Vorliebe). */
export function SelfPreferencesSection({
  profilesApi,
  spaceId,
  accountId,
  items,
  addRequest,
  intro,
  birthday,
}: {
  profilesApi: ProfilesApi;
  spaceId: string;
  accountId: string;
  items: ProfilePreferenceView[];
  addRequest?: number;
  /** Who sees this. */
  intro: string;
  birthday: Date | null | undefined;
}) {
  const { t } = useTranslation();
  return (
    <PreferenceManager
      facts={<ProfileFacts birthday={birthday} />}
      showAddButton={false}
      addRequest={addRequest}
      profilesApi={profilesApi}
      spaceId={spaceId}
      accountId={accountId}
      visibility={ProfileVisibility.SELF_PROFILE}
      items={items}
      title={t('profiles.selfTitle')}
      intro={intro}
      emptyTitle={t('profiles.emptySelfTitle')}
      emptyBody={t('profiles.emptySelfBody')}
    />
  );
}

/** Partner's shared preferences section (read-only). */
export function PartnerProfileSection({
  profilesApi,
  spaceId,
  partnerId,
  partnerName,
}: {
  profilesApi: ProfilesApi;
  spaceId: string;
  partnerId: string;
  partnerName: string;
}) {
  const { t } = useTranslation();

  const partnerQuery = useQuery({
    queryKey: ['partner-profile', spaceId, partnerId],
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet(
          {
            accountId: partnerId,
            spaceId,
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  return (
    <section
      className="layout-panel profile-section"
      aria-labelledby="partner-profile-title"
    >
      <h2 id="partner-profile-title">
        {t('profiles.partnerTitle', { name: partnerName })}
      </h2>

      {partnerQuery.isLoading ? (
        <UiState kind="loading" title={t('profiles.loading')} />
      ) : null}
      {partnerQuery.error ? (
        <ProblemState
          error={partnerQuery.error}
          onRetry={() => void partnerQuery.refetch()}
        />
      ) : null}
      {partnerQuery.data?.preferences.length === 0 ? (
        <UiState
          kind="empty"
          title={t('profiles.partnerEmpty', { name: partnerName })}
        />
      ) : null}
      {partnerQuery.data?.preferences.length ? (
        <ul className="profile-preference-list">
          {partnerQuery.data.preferences.map((preference) => (
            <li key={preference.id} className="profile-preference-card">
              <div className="profile-preference-meta">
                <span>{t(`profiles.category.${preference.category}`)}</span>
                <span>{t(`profiles.sentiment.${preference.sentiment}`)}</span>
              </div>
              <h3>{preference.topic}</h3>
              <p>{preference.value}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PrivatePartnerNotesPrivacyNotice({ id }: { id?: string }) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  return (
    <div id={id} className="private-partner-notes-badge" role="note">
      <span className="private-partner-notes-icon" aria-hidden="true">
        <DestinationIcon icon="private" />
      </span>
      <span>{partnerText('privateArea.entry.privacy')}</span>
    </div>
  );
}

/** Private partner notes section with visually explicit privacy indicator. */
export function PrivatePartnerNotesSection({
  profilesApi,
  spaceId,
  partnerId,
  partnerName,
  items,
  showPrivacyNotice = true,
}: {
  profilesApi: ProfilesApi;
  spaceId: string;
  partnerId: string;
  partnerName: string;
  items: ProfilePreferenceView[];
  showPrivacyNotice?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="private-partner-notes-wrapper">
      {showPrivacyNotice ? <PrivatePartnerNotesPrivacyNotice /> : null}
      <PreferenceManager
        floatingAdd
        profilesApi={profilesApi}
        spaceId={spaceId}
        accountId={partnerId}
        visibility={ProfileVisibility.PRIVATE_PARTNER_NOTE}
        items={items}
        title={t('profiles.privateTitle', { name: partnerName })}
        intro=""
        emptyTitle={t('profiles.emptyPrivateTitle')}
        emptyBody={t('profiles.emptyPrivateBody')}
      />
    </div>
  );
}

/** Composite preference section for backward compatibility. */
export function ProfilePreferencesSection({
  apiBaseUrl,
  accessToken,
  account,
  spaceId,
  addPreferenceRequest = 0,
  nicknameRequest = 0,
}: {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
  /** Raised by the page's actions menu (add a preference). */
  addPreferenceRequest?: number;
  /** Raised by the page's actions menu (set the partner's nickname). */
  nicknameRequest?: number;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const [partnerOpen, setPartnerOpen] = useState(false);
  // The nickname lives in the partner block: asking for it opens the block.
  const shownNicknameRequest = useRef(0);
  useEffect(() => {
    if (nicknameRequest === shownNicknameRequest.current) return;
    shownNicknameRequest.current = nicknameRequest;
    setPartnerOpen(true);
  }, [nicknameRequest]);
  const configuration = useMemo(
    () =>
      new Configuration({
        basePath: apiBaseUrl,
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    [accessToken, apiBaseUrl],
  );
  const profilesApi = useMemo(
    () => new ProfilesApi(configuration),
    [configuration],
  );
  const spacesApi = useMemo(
    () => new SpacesApi(configuration),
    [configuration],
  );

  const spaceQuery = useQuery({
    queryKey: ['space', spaceId],
    queryFn: async () => {
      try {
        return await spacesApi.getSpaceApiV1SpacesSpaceIdGet({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  // Shares the read of the identity panel above.
  const ownProfileQuery = useQuery({
    queryKey: authorSummaryQueryKeys.profileIdentity(spaceId, account.id),
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet(
          { accountId: account.id, spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  const preferencesQuery = useQuery({
    queryKey: ['profile-preferences', spaceId],
    queryFn: async () => {
      try {
        return await profilesApi.listProfilePreferencesApiV1SpacesSpaceIdProfilePreferencesGet(
          { spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  const partner =
    spaceQuery.data?.partners.find(
      (candidate) => candidate.id !== account.id,
    ) ?? null;
  const partnerName = partner
    ? relationshipLabel(
        partner.id,
        partner.displayName,
        t('couplePresencePartnerFallback'),
      )
    : '';

  const selfPreferences = preferencesQuery.data
    ? preferencesQuery.data.filter(
        (pref) =>
          pref.accountId === account.id &&
          pref.visibility === ProfileVisibility.SELF_PROFILE,
      )
    : [];

  return (
    <div className="profile-preferences-section">
      {preferencesQuery.isLoading ? (
        <UiState kind="loading" title={t('profiles.preferencesLoading')} />
      ) : null}
      {preferencesQuery.error ? (
        <ProblemState
          error={preferencesQuery.error}
          onRetry={() => void preferencesQuery.refetch()}
        />
      ) : null}
      {preferencesQuery.data ? (
        <SelfPreferencesSection
          profilesApi={profilesApi}
          spaceId={spaceId}
          accountId={account.id}
          items={selfPreferences}
          addRequest={addPreferenceRequest}
          birthday={ownProfileQuery.data?.birthday}
          intro={
            partner
              ? t('profiles.selfIntro', { name: partnerName })
              : spaceQuery.data
                ? t('profiles.selfIntroAlone')
                : ''
          }
        />
      ) : null}

      {partner ? (
        <details
          className="profile-partner-disclosure"
          open={partnerOpen}
          onToggle={(event) => setPartnerOpen(event.currentTarget.open)}
        >
          <summary>
            {t('profiles.partnerSection', { name: partnerName })}
          </summary>
          <div className="profile-partner-block">
            <PartnerIdentityPanel
              key={`${account.id}:${spaceId}:${partner.id}`}
              apiBaseUrl={apiBaseUrl}
              accessToken={accessToken}
              account={account}
              spaceId={spaceId}
              nicknameRequest={nicknameRequest}
            />
            <PartnerProfileSection
              profilesApi={profilesApi}
              spaceId={spaceId}
              partnerId={partner.id}
              partnerName={partnerName}
            />
          </div>
        </details>
      ) : null}
    </div>
  );
}

export const ProfilePage = ProfilePreferencesSection;
