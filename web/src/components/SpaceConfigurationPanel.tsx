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
  dailyModuleToggleUpdate,
  spaceConfigurationQueryOptions,
  suggestedDailyContextTimezone,
  useSpaceConfigurationWrite,
} from '../client/spaceConfiguration';
import { useTranslation } from '../i18n';
import { BatteryIcon } from './DailyEnergyBattery';
import { EimirIcon } from './EimirIcon';
import { ItemMenuOption, ItemMenuSheet } from './ItemActions';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProblemState } from './ProblemState';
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

type Feature =
  | 'supportGesturesEnabled'
  | 'sharedAchievementsEnabled'
  | 'vibeCheckEnabled'
  | 'energyCheckInEnabled';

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
  const [choosing, setChoosing] = useState(false);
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

  function change(update: SpaceConfigurationUpdate, onSuccess?: () => void) {
    if (!save.isPending) save.mutate({ update, base }, { onSuccess });
  }

  const managerId = configuration.configurationManagerAccountId;
  const manager = space.data?.partners.find(
    ({ id }) => id === managerId && id !== accountId,
  );
  const managerName = manager
    ? relationshipLabel(manager.id, manager.displayName, '')
    : '';
  const alone =
    space.data !== undefined &&
    !space.data.partners.some(({ id }) => id !== accountId);

  const failure = save.error ? clientProblemKind(save.error) : null;
  const problem =
    failure === 'conflict' ? (
      <p className="shared-features-conflict" role="alert">
        {t('profileIdentity.spaceConfigurationConflict')}
      </p>
    ) : failure && failure !== 'permission' ? (
      <ProblemState error={save.error} />
    ) : null;

  function feature(
    field: Feature,
    icon: ReactNode,
    title: string,
    description: string,
    update: SpaceConfigurationUpdate = { [field]: !configuration[field] },
  ) {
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
            onCheckedChange={() => change(update)}
          />
        ) : (
          <>
            <span className="shared-feature-copy">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <span className="shared-feature-state">
              {t(
                configuration[field]
                  ? 'profileIdentity.spaceModuleOn'
                  : 'profileIdentity.spaceModuleOff',
              )}
            </span>
          </>
        )}
      </li>
    );
  }

  const daily = (field: 'vibeCheckEnabled' | 'energyCheckInEnabled') =>
    dailyModuleToggleUpdate(
      configuration,
      field,
      suggestedDailyContextTimezone(),
    );
  const { vibeVisibilityMode, energyVisibilityMode } = shown;
  const mode =
    vibeVisibilityMode === energyVisibilityMode ? vibeVisibilityMode : null;
  const visibilityState = t(
    mode ? modeTitle(mode) : 'profileIdentity.visibilityDiffers',
  );

  return (
    <div className="shared-features">
      <p className="shared-features-intro">
        {alone
          ? t('profileIdentity.spaceConfigurationAlone')
          : canManage
            ? t('profileIdentity.spaceConfigurationIntro')
            : managerName
              ? t('profileIdentity.spaceConfigurationManagedBy', {
                  name: managerName,
                })
              : t('profileIdentity.spaceConfigurationReadOnlyIntro')}
      </p>

      {choosing ? null : problem}

      <section aria-labelledby={`${groupId}-signs`}>
        <h2 id={`${groupId}-signs`}>{t('profileIdentity.sharedGroupSigns')}</h2>
        <ul className="shared-feature-list">
          {feature(
            'supportGesturesEnabled',
            <EimirIcon name="denken" />,
            t('profileIdentity.supportGesturesTitle'),
            t('profileIdentity.supportGesturesIntro'),
          )}
          {feature(
            'sharedAchievementsEnabled',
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
            'vibeCheckEnabled',
            <EimirIcon name="vibe" />,
            t('profileIdentity.vibeCheckTitle'),
            t('profileIdentity.vibeCheckIntro'),
            daily('vibeCheckEnabled'),
          )}
          {feature(
            'energyCheckInEnabled',
            <BatteryIcon value={100} />,
            t('profileIdentity.energyCheckInTitle'),
            t('profileIdentity.energyCheckInIntro'),
            daily('energyCheckInEnabled'),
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
                <span className="shared-feature-copy">
                  <strong>{t('profileIdentity.visibilityTitle')}</strong>
                  <span>{visibilityState}</span>
                </span>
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
    </div>
  );
}
