import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId, useRef, useState } from 'react';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { DailyCheckInVisibilityMode } from '../api/generated/models/DailyCheckInVisibilityMode';
import type { SpaceConfigurationUpdate } from '../api/generated/models/SpaceConfigurationUpdate';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import {
  spaceConfigurationQueryOptions,
  useSpaceConfigurationWrite,
} from '../client/spaceConfiguration';
import {
  SUGGESTED_FIELDS,
  type Suggested,
  suggestedUpdate,
  useSpaceSuggestion,
} from '../client/spaceSuggestion';
import { useTranslation } from '../i18n';
import { BatteryIcon } from './DailyEnergyBattery';
import { EimirIcon } from './EimirIcon';
import { ItemMenuOption, ItemMenuSheet } from './ItemActions';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProblemState } from './ProblemState';
import {
  SharedFeatureSuggestionCard,
  suggestedTitle,
  suggestedValue,
} from './SharedFeatureSuggestionCard';
import { UiState } from './UiState';
import './SpaceConfigurationPanel.css';

const MODES = [
  {
    mode: 'IMMEDIATE',
    icon: 'eye',
    title: 'profileIdentity.visibilityImmediate',
    hint: 'profileIdentity.visibilityImmediateHint',
  },
  {
    mode: 'MUTUAL_REVEAL',
    icon: 'gemeinsam',
    title: 'profileIdentity.visibilityMutualReveal',
    hint: 'profileIdentity.visibilityMutualRevealHint',
  },
] as const;

const modeTitle = (mode: DailyCheckInVisibilityMode) =>
  MODES[mode === 'MUTUAL_REVEAL' ? 1 : 0].title;

type Feature = keyof typeof SUGGESTED_FIELDS;

/** What the two use together; only one of them may change it. */
export function SpaceConfigurationPanel({
  spacesApi,
  accountId,
  spaceId,
}: {
  spacesApi: SpacesApi;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const groupId = useId();
  const query = useQuery(
    spaceConfigurationQueryOptions(spacesApi, accountId, spaceId),
  );
  // Shares the cache entry of the relationship settings section.
  const space = useQuery({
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
  const save = useSpaceConfigurationWrite({ spacesApi, accountId, spaceId });
  const suggestions = useSpaceSuggestion({ spacesApi, accountId, spaceId });
  const { action } = suggestions;
  const [choosing, setChoosing] = useState(false);
  // The setting the partner is about to suggest, and what opened its sheet.
  const [asking, setAsking] = useState<Feature | 'VISIBILITY' | null>(null);
  const askedFrom = useRef<HTMLButtonElement | null>(null);
  const intro = useRef<HTMLParagraphElement>(null);
  const visibilityRow = useRef<HTMLButtonElement>(null);

  if (!query.data)
    return query.error ? (
      <ProblemState error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <UiState
        kind="loading"
        title={t('profileIdentity.spaceConfigurationLoading')}
      />
    );

  const base = query.data;
  const { configuration } = base;
  const canManage = configuration.canManageSpaceConfiguration;
  const pending = save.isPending ? save.variables.update : null;
  // A choice shows at once; the answer of the server confirms or replaces it.
  const shown = { ...configuration, ...pending };

  function change(
    update: SpaceConfigurationUpdate,
    onSuccess?: () => void,
    afterUndo?: () => Promise<unknown>,
  ) {
    if (save.isPending) return;
    action.reset();
    save.mutate(
      { update, base, afterUndo },
      {
        onSuccess: () => {
          // The change may have answered a suggestion.
          void suggestions.refresh();
          onSuccess?.();
        },
      },
    );
  }

  const managerId = configuration.configurationManagerAccountId;
  const manager = space.data?.partners.find(
    ({ id }) => id === managerId && id !== accountId,
  );
  const managerName = manager
    ? relationshipLabel(manager.id, manager.displayName, '')
    : '';
  const other = space.data?.partners.find(({ id }) => id !== accountId);
  const otherName =
    (other && relationshipLabel(other.id, other.displayName, '')) ||
    t('couplePresencePartnerFallback');
  const suggestion = suggestions.state?.suggestion ?? null;
  const canSuggest = !canManage && Boolean(suggestions.state?.canSuggest);
  const openSuggestion =
    suggestion?.suggestedByMe && suggestion.status === 'OPEN'
      ? suggestion
      : null;

  function send(suggested: Suggested) {
    if (action.isPending) return;
    action.mutate(
      {
        do: 'suggest',
        ...suggested,
        said: {
          key: 'sharedSuggestions.sent',
          options: { name: otherName },
        },
      },
      { onSuccess: () => setAsking(null) },
    );
  }

  function ask(feature: Feature | 'VISIBILITY', from: HTMLButtonElement) {
    action.reset();
    askedFrom.current = from;
    setAsking(feature);
  }

  /** The card goes with its buttons: focus stays on the page. */
  const toPage = () => intro.current?.focus();

  /** A row of whoever may not change it: it opens the suggestion, where allowed. */
  function reading(
    feature: Feature | 'VISIBILITY',
    title: string,
    description: string,
    state?: string,
  ) {
    const text = (
      <span className="shared-feature-copy">
        <strong>{title}</strong> <span>{description}</span>
        {openSuggestion?.feature === feature ? (
          <span className="shared-feature-suggested">
            {' '}
            {t('sharedSuggestions.onRow', {
              value: suggestedValue(t, openSuggestion.value),
            })}
          </span>
        ) : null}
      </span>
    );
    const value = state ? (
      <span className="shared-feature-state">{state}</span>
    ) : null;
    if (!canSuggest)
      return (
        <>
          {text}
          {value}
        </>
      );
    return (
      <>
        <button
          type="button"
          className="shared-feature-choose shared-feature-ask"
          aria-haspopup="dialog"
          onClick={(event) => ask(feature, event.currentTarget)}
        >
          {text} {value}
        </button>
        <EimirIcon name="chevron-right" />
      </>
    );
  }

  const alone =
    space.data !== undefined &&
    !space.data.partners.some(({ id }) => id !== accountId);

  const failed = save.error ?? action.error;
  const failure = failed ? clientProblemKind(failed) : null;
  const problem =
    failure === 'conflict' ? (
      <p className="shared-features-conflict" role="alert">
        {t('profileIdentity.spaceConfigurationConflict')}
      </p>
    ) : failure && failure !== 'permission' ? (
      <ProblemState error={failed} />
    ) : null;

  function feature(
    name: Feature,
    icon: ReactNode,
    title: string,
    description: string,
  ) {
    const field = SUGGESTED_FIELDS[name];
    return (
      <li className="shared-feature">
        {icon}
        {canManage ? (
          <PreferenceSwitch
            label={title}
            description={description}
            checked={Boolean(shown[field])}
            // The one just used keeps focus; a second tap on it does nothing.
            disabled={pending !== null && !(field in pending)}
            onCheckedChange={() =>
              change(
                suggestedUpdate(configuration, {
                  feature: name,
                  value: configuration[field] ? 'OFF' : 'ON',
                }),
              )
            }
          />
        ) : (
          reading(
            name,
            title,
            description,
            t(
              configuration[field]
                ? 'profileIdentity.spaceModuleOn'
                : 'profileIdentity.spaceModuleOff',
            ),
          )
        )}
      </li>
    );
  }

  const { vibeVisibilityMode, energyVisibilityMode } = shown;
  const mode =
    vibeVisibilityMode === energyVisibilityMode ? vibeVisibilityMode : null;
  const visibilityState = t(
    mode ? modeTitle(mode) : 'profileIdentity.visibilityDiffers',
  );

  return (
    <div className="shared-features">
      <p ref={intro} tabIndex={-1} className="shared-features-intro">
        {alone
          ? t('profileIdentity.spaceConfigurationAlone')
          : canManage
            ? t('profileIdentity.spaceConfigurationIntro')
            : managerName
              ? t('profileIdentity.spaceConfigurationManagedBy', {
                  name: managerName,
                })
              : t('profileIdentity.spaceConfigurationReadOnlyIntro')}
        {canSuggest ? ` ${t('sharedSuggestions.hint')}` : null}
      </p>

      {choosing || asking ? null : problem}

      {suggestion && suggestion.suggestedByMe !== canManage ? (
        <SharedFeatureSuggestionCard
          suggestion={suggestion}
          name={otherName}
          disabled={save.isPending || action.isPending}
          onAccept={() =>
            change(suggestedUpdate(configuration, suggestion), toPage, () =>
              suggestions.reopen(suggestion.id),
            )
          }
          onDecline={() => {
            save.reset();
            action.mutate(
              {
                do: 'decline',
                id: suggestion.id,
                said: { key: 'sharedSuggestions.kept' },
                undoWith: { do: 'reopen', id: suggestion.id },
              },
              { onSuccess: toPage },
            );
          }}
          onWithdraw={() =>
            action.mutate(
              {
                do: 'withdraw',
                ...(openSuggestion
                  ? {
                      said: { key: 'sharedSuggestions.withdrawn' },
                      undoWith: {
                        do: 'suggest',
                        feature: openSuggestion.feature,
                        value: openSuggestion.value,
                      },
                    }
                  : {}),
              },
              { onSuccess: toPage },
            )
          }
        />
      ) : null}

      <section aria-labelledby={`${groupId}-signs`}>
        <h2 id={`${groupId}-signs`}>{t('profileIdentity.sharedGroupSigns')}</h2>
        <ul className="shared-feature-list">
          {feature(
            'SUPPORT_GESTURES',
            <EimirIcon name="denken" />,
            t('profileIdentity.supportGesturesTitle'),
            t('profileIdentity.supportGesturesIntro'),
          )}
          {feature(
            'SHARED_ACHIEVEMENTS',
            <EimirIcon name="meilensteine" />,
            t('profileIdentity.sharedAchievementsTitle'),
            t('profileIdentity.sharedAchievementsIntro'),
          )}
        </ul>
      </section>

      <section aria-labelledby={`${groupId}-daily`}>
        <h2 id={`${groupId}-daily`}>{t('profileIdentity.sharedGroupDaily')}</h2>
        <ul className="shared-feature-list">
          {feature(
            'VIBE_CHECK',
            <EimirIcon name="vibe" />,
            t('profileIdentity.vibeCheckTitle'),
            t('profileIdentity.vibeCheckIntro'),
          )}
          {feature(
            'ENERGY_CHECK_IN',
            <BatteryIcon value={100} />,
            t('profileIdentity.energyCheckInTitle'),
            t('profileIdentity.energyCheckInIntro'),
          )}
          {shown.vibeCheckEnabled || shown.energyCheckInEnabled ? (
            <li className="shared-feature">
              <EimirIcon name="eye" />
              {canManage ? (
                <>
                  <button
                    ref={visibilityRow}
                    type="button"
                    className="shared-feature-choose"
                    aria-haspopup="dialog"
                    disabled={save.isPending && !choosing}
                    onClick={() => {
                      save.reset();
                      setChoosing(true);
                    }}
                  >
                    <span className="shared-feature-copy">
                      <strong>{t('profileIdentity.visibilityTitle')}</strong>{' '}
                      <span>{visibilityState}</span>
                    </span>
                  </button>
                  <EimirIcon name="chevron-right" />
                </>
              ) : (
                reading(
                  'VISIBILITY',
                  t('profileIdentity.visibilityTitle'),
                  visibilityState,
                )
              )}
            </li>
          ) : null}
        </ul>
        {canManage ? (
          <p className="shared-features-note">
            {t('profileIdentity.spaceModulesKeepDataNote')}
          </p>
        ) : null}
      </section>

      <ItemMenuSheet
        open={choosing && canManage}
        title={t('profileIdentity.visibilityTitle')}
        restoreFocusRef={visibilityRow}
        isCloseBlocked={save.isPending}
        onClose={() => {
          save.reset();
          setChoosing(false);
        }}
        footnote={
          mode
            ? t('profileIdentity.visibilityBoth')
            : t('profileIdentity.visibilityDiffersDetail', {
                vibe: t(modeTitle(vibeVisibilityMode)),
                energy: t(modeTitle(energyVisibilityMode)),
              })
        }
      >
        {MODES.map((option) => (
          <ItemMenuOption
            key={option.mode}
            icon={option.icon}
            title={t(option.title)}
            hint={t(option.hint)}
            selected={mode === option.mode}
            onClick={() => {
              if (mode === option.mode) {
                if (!save.isPending) setChoosing(false);
                return;
              }
              change(
                {
                  vibeVisibilityMode: option.mode,
                  energyVisibilityMode: option.mode,
                },
                () => setChoosing(false),
              );
            }}
          />
        ))}
        {choosing ? problem : null}
      </ItemMenuSheet>
      <ItemMenuSheet
        open={asking !== null && canSuggest}
        title={asking ? t(suggestedTitle(asking)) : ''}
        restoreFocusRef={askedFrom}
        isCloseBlocked={action.isPending}
        onClose={() => {
          action.reset();
          setAsking(null);
        }}
        footnote={
          <>
            {asking === 'VISIBILITY'
              ? `${t('profileIdentity.visibilityBoth')} `
              : null}
            {t('sharedSuggestions.explain', { name: otherName })}
            {openSuggestion && openSuggestion.feature !== asking
              ? ` ${t('sharedSuggestions.replaces')}`
              : null}
          </>
        }
      >
        {asking === 'VISIBILITY' ? (
          MODES.map((option) => (
            <ItemMenuOption
              key={option.mode}
              icon={option.icon}
              title={t(option.title)}
              hint={t(option.hint)}
              selected={mode === option.mode}
              onClick={() => {
                if (mode === option.mode) {
                  if (!action.isPending) setAsking(null);
                  return;
                }
                send({ feature: 'VISIBILITY', value: option.mode });
              }}
            />
          ))
        ) : asking === null ? null : openSuggestion?.feature === asking ? (
          <p>{t('sharedSuggestions.already')}</p>
        ) : (
          <button
            type="button"
            className="shared-feature-send"
            aria-disabled={action.isPending || undefined}
            onClick={() =>
              send({
                feature: asking,
                value: configuration[SUGGESTED_FIELDS[asking]] ? 'OFF' : 'ON',
              })
            }
          >
            {t(
              configuration[SUGGESTED_FIELDS[asking]]
                ? 'sharedSuggestions.suggestOff'
                : 'sharedSuggestions.suggestOn',
            )}
          </button>
        )}
        {asking ? problem : null}
      </ItemMenuSheet>
    </div>
  );
}
