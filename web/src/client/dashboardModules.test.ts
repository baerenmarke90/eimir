import contract from './dashboardModuleCatalog.contract.json';
import {
  DASHBOARD_MODULE_CATALOG,
  DASHBOARD_MODULE_KEYS,
  dashboardModuleDefaultVisible,
} from './dashboardModules';

describe('dashboardModules', () => {
  it('keeps the accepted #1189 Today defaults for accounts without a #1194 personal order', () => {
    expect(DASHBOARD_MODULE_KEYS).toEqual([
      'relationship_presence',
      'partner_distance',
      'new_for_you',
      'shared_experience',
      'daily_quote',
      'games_waiting',
      'keepsake',
      'upcoming',
      'pinned_collection',
      'pinned_note',
      'retrospective',
      'relationship_signal',
      'monthly_highlights',
      'recent_shared',
      'shared_story_summary',
      'shared_garden',
    ]);
  });

  it('keeps only the opt-in modules hidden without a saved choice', () => {
    expect(
      DASHBOARD_MODULE_KEYS.filter(
        (key) => !dashboardModuleDefaultVisible(key),
      ),
    ).toEqual(['daily_quote', 'shared_garden']);
  });

  it('registers every module key exactly once', () => {
    expect(new Set(DASHBOARD_MODULE_KEYS).size).toBe(
      DASHBOARD_MODULE_KEYS.length,
    );
  });

  it('gives every catalog entry a non-empty i18n label key', () => {
    for (const entry of DASHBOARD_MODULE_CATALOG) {
      expect(entry.labelKey.length).toBeGreaterThan(0);
    }
  });

  it('matches the authoritative cross-layer catalog contract exactly (#817 PO correction)', () => {
    // dashboardModuleCatalog.contract.json is the single source of truth
    // both the Web and backend catalogs are independently tested against
    // (see backend/tests/unit/test_dashboard_catalog_parity.py), so neither
    // layer can register a module - or an order - the other doesn't know
    // about.
    expect(DASHBOARD_MODULE_KEYS).toEqual(contract.moduleKeys);
  });
});
