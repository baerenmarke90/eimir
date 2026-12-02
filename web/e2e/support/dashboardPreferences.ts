import { DASHBOARD_MODULE_KEYS } from '../../src/client/dashboardModules';

/** A person who keeps every module but the garden on Wir, the daily quote included. */
export const PREFERENCES_WITH_QUOTE = {
  items: DASHBOARD_MODULE_KEYS.map((moduleKey) => ({
    moduleKey,
    visible: moduleKey !== 'shared_garden',
  })),
};
