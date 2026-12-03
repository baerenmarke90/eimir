import { useLocation, useNavigate } from 'react-router-dom';
import {
  appRoutePath,
  COLLECTION_CREATE_ROUTE,
  MEMORY_CREATE_ROUTE,
  PLAN_CREATE_ROUTE,
  WISH_CREATE_ROUTE,
} from '../client/routes';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTranslation } from '../i18n';
import { AddActionLink } from './AddAction';
import {
  ContextualCreateMenu,
  type ContextualCreateTarget,
} from './ContextualCreateMenu';

/**
 * Wir is the overview, so its create button offers every create task, not
 * only moments (#2063, Product Owner 2026-11-19). A moment is one entry: its
 * kind follows what is added in the editor.
 */
const everythingTargets = [
  {
    to: MEMORY_CREATE_ROUTE,
    labelKey: 'navigation.quickCreateMoment',
    icon: 'erinnerungen',
  },
  {
    to: PLAN_CREATE_ROUTE,
    labelKey: 'navigation.quickCreatePlan',
    icon: 'planen',
  },
  {
    to: WISH_CREATE_ROUTE,
    labelKey: 'navigation.quickCreateWish',
    icon: 'wuensche',
  },
  {
    to: COLLECTION_CREATE_ROUTE,
    labelKey: 'navigation.quickCreateList',
    icon: 'listen',
  },
] as const satisfies readonly ContextualCreateTarget[];

/** Opens the one moment editor, or on Wir the choice of every create task. */
export function MomentCreateMenu({
  floating = false,
  everything = false,
  taskItemKey = 'moment-create',
}: {
  floating?: boolean;
  /** Distinguishes a second instance on the same screen (the top bar's). */
  taskItemKey?: string;
  /** Also offer Plan, Wish and List (the Wir overview). */
  everything?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const { pathname } = useLocation();
  // The same menu also sits in the shell's top bar; only Wir offers games.
  const onWir = pathname.replace(/\/$/, '') === appRoutePath('today');
  if (everything)
    return (
      <ContextualCreateMenu
        labelKey="navigation.quickCreateTitle"
        targets={everythingTargets}
        taskItemKey={taskItemKey}
        floating={floating}
        offerGames={onWir}
      />
    );
  return (
    <AddActionLink
      to={MEMORY_CREATE_ROUTE}
      label={t('story.addMoment')}
      floating={floating}
      data-task-item-key={taskItemKey}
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
        const taskOriginKey = captureOrigin({ selectedKey: taskItemKey });
        void navigate(MEMORY_CREATE_ROUTE, {
          state: taskOriginKey ? { taskOriginKey } : undefined,
        });
      }}
    />
  );
}
