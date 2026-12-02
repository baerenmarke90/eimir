import type { DashboardModulePreferenceList } from '../api/generated/models/DashboardModulePreferenceList';
import { DASHBOARD_MODULE_KEYS } from './dashboardModules';
import {
  dashboardPreferencesQueryKey,
  effectiveUpcomingItemLimit,
  isDashboardModuleVisible,
  limitUpcomingItems,
  orderedDashboardModuleKeys,
  selectedDashboardCollectionId,
  withDashboardModuleOrder,
} from './dashboardPreferences';

function preferences(itemLimit: number): DashboardModulePreferenceList {
  return {
    items: [{ moduleKey: 'upcoming', itemLimit }],
  } as unknown as DashboardModulePreferenceList;
}

function withVisibility(
  moduleKey: string,
  visible: boolean,
): DashboardModulePreferenceList {
  return {
    items: [{ moduleKey, visible }],
  } as unknown as DashboardModulePreferenceList;
}

describe('dashboardPreferences', () => {
  it('inserts the daily quote beside the hero in a complete legacy personal order', () => {
    const legacy = [...DASHBOARD_MODULE_KEYS]
      .reverse()
      .filter((key) => key !== 'daily_quote');
    const migrated = orderedDashboardModuleKeys({
      items: legacy.map((moduleKey) => ({ moduleKey, visible: true })),
    });
    expect(migrated[0]).toBe('relationship_presence');
    expect(
      migrated.filter(
        (key) => key !== 'daily_quote' && key !== 'relationship_presence',
      ),
    ).toEqual(legacy.filter((key) => key !== 'relationship_presence'));
    expect(migrated.indexOf('daily_quote')).toBe(
      migrated.indexOf('shared_experience') + 1,
    );
  });
  it('preserves the old personal order while inserting both additive modules', () => {
    const legacy = [...DASHBOARD_MODULE_KEYS]
      .reverse()
      .filter(
        (key) =>
          key !== 'daily_quote' &&
          key !== 'shared_experience' &&
          key !== 'partner_distance' &&
          key !== 'new_for_you',
      );
    const migrated = orderedDashboardModuleKeys({
      items: legacy.map((moduleKey) => ({ moduleKey, visible: true })),
    });
    expect(
      migrated.filter(
        (key) =>
          key !== 'daily_quote' &&
          key !== 'shared_experience' &&
          key !== 'partner_distance' &&
          key !== 'new_for_you' &&
          key !== 'relationship_presence',
      ),
    ).toEqual(legacy.filter((key) => key !== 'relationship_presence'));
    expect(migrated[0]).toBe('relationship_presence');
    // #1792 enters directly below the couple hero for older saved orders.
    expect(migrated.indexOf('partner_distance')).toBe(
      migrated.indexOf('relationship_presence') + 1,
    );
    // #2345 B: what is new for the reader follows the hero and distance.
    expect(migrated.indexOf('new_for_you')).toBe(
      migrated.indexOf('partner_distance') + 1,
    );
    expect(migrated.indexOf('shared_experience')).toBe(
      migrated.indexOf('new_for_you') + 1,
    );
    expect(migrated.indexOf('daily_quote')).toBe(
      migrated.indexOf('shared_experience') + 1,
    );
  });
  it('inserts independent rediscovery without resetting a legacy personal order or visibility', () => {
    const legacy = [...DASHBOARD_MODULE_KEYS]
      .reverse()
      .filter((key) => key !== 'retrospective');
    const items = legacy.map((moduleKey) => ({
      moduleKey,
      visible: moduleKey !== 'relationship_signal',
    }));
    const order = orderedDashboardModuleKeys({ items });
    expect(order[0]).toBe('relationship_presence');
    expect(
      order.filter(
        (key) => key !== 'retrospective' && key !== 'relationship_presence',
      ),
    ).toEqual(legacy.filter((key) => key !== 'relationship_presence'));
    expect(order.indexOf('retrospective')).toBe(
      order.indexOf('pinned_note') + 1,
    );
    expect(isDashboardModuleVisible({ items }, 'relationship_signal')).toBe(
      false,
    );
    expect(isDashboardModuleVisible({ items }, 'retrospective')).toBe(true);
  });

  it('keeps a saved order that predates pinned notes and places the new module after the lists', () => {
    const saved = [...DASHBOARD_MODULE_KEYS]
      .reverse()
      .filter((key) => key !== 'pinned_note');
    const order = orderedDashboardModuleKeys({
      items: saved.map((moduleKey) => ({ moduleKey, visible: true })),
    });
    expect(order.filter((key) => key !== 'pinned_note')).toEqual([
      'relationship_presence',
      ...saved.filter((key) => key !== 'relationship_presence'),
    ]);
    expect(order.indexOf('pinned_note')).toBe(
      order.indexOf('pinned_collection') + 1,
    );
  });

  it('pins the couple hero above older personal orders without dropping hidden preferences', () => {
    const keys = [...DASHBOARD_MODULE_KEYS].reverse();
    const value = {
      items: keys.map((moduleKey) => ({
        moduleKey,
        visible:
          moduleKey !== 'relationship_presence' && moduleKey !== 'keepsake',
      })),
    };
    expect(orderedDashboardModuleKeys(value)).toEqual([
      'relationship_presence',
      ...keys.filter((key) => key !== 'relationship_presence'),
    ]);
    expect(isDashboardModuleVisible(value, 'relationship_presence')).toBe(true);
    expect(isDashboardModuleVisible(value, 'keepsake')).toBe(false);
  });

  it('scopes query cache entries by account and Space', () => {
    expect(dashboardPreferencesQueryKey('account-a', 'space-a')).toEqual([
      'dashboard-preferences',
      'account-a',
      'space-a',
    ]);
    expect(dashboardPreferencesQueryKey('account-b', 'space-a')).not.toEqual(
      dashboardPreferencesQueryKey('account-a', 'space-a'),
    );
    expect(dashboardPreferencesQueryKey('account-a', 'space-b')).not.toEqual(
      dashboardPreferencesQueryKey('account-a', 'space-a'),
    );
  });

  it.each([
    [undefined, 1],
    [preferences(1), 1],
    [preferences(2), 2],
    [preferences(3), 3],
    [preferences(4), 1],
    [{ items: [] }, 1],
  ])('resolves only valid effective limits', (value, expected) => {
    expect(effectiveUpcomingItemLimit(value)).toBe(expected);
  });

  it.each([
    [undefined, ['first']],
    [preferences(1), ['first']],
    [preferences(2), ['first', 'second']],
    [preferences(3), ['first', 'second', 'third']],
  ])(
    'limits without reordering the authoritative candidates',
    (value, expected) => {
      expect(
        limitUpcomingItems(['first', 'second', 'third', 'fourth'], value),
      ).toEqual(expected);
    },
  );

  it.each([
    [[], []],
    [['first'], ['first']],
    [
      ['first', 'second'],
      ['first', 'second'],
    ],
  ])('never fabricates unavailable items', (items, expected) => {
    expect(limitUpcomingItems(items, preferences(3))).toEqual(expected);
  });

  describe('selectedDashboardCollectionId', () => {
    it('returns the selected resource only for the requested module', () => {
      const value = {
        items: [
          {
            moduleKey: 'pinned_collection',
            visible: true,
            selectedCollectionId: 'collection-1',
          },
        ],
      } as DashboardModulePreferenceList;

      expect(selectedDashboardCollectionId(value, 'pinned_collection')).toBe(
        'collection-1',
      );
      expect(selectedDashboardCollectionId(value, 'keepsake')).toBeNull();
    });

    it('returns null when no resource is selected', () => {
      expect(
        selectedDashboardCollectionId({ items: [] }, 'pinned_collection'),
      ).toBeNull();
    });
  });

  describe('isDashboardModuleVisible', () => {
    it('defaults every registered module to visible without a preferences response', () => {
      for (const key of DASHBOARD_MODULE_KEYS) {
        expect(isDashboardModuleVisible(undefined, key)).toBe(
          key !== 'shared_story_summary' &&
            key !== 'shared_garden' &&
            key !== 'daily_quote',
        );
      }
    });

    it('keeps the opt-in shared garden hidden until it is explicitly shown', () => {
      // Saved preferences from before the module existed have no row for it.
      expect(isDashboardModuleVisible({ items: [] }, 'shared_garden')).toBe(
        false,
      );
      expect(
        isDashboardModuleVisible(
          withVisibility('keepsake', true),
          'shared_garden',
        ),
      ).toBe(false);
      expect(
        isDashboardModuleVisible(
          withVisibility('shared_garden', true),
          'shared_garden',
        ),
      ).toBe(true);
      expect(
        isDashboardModuleVisible(
          withVisibility('shared_garden', false),
          'shared_garden',
        ),
      ).toBe(false);
    });

    it('accepts an older complete order without the garden and keeps it hidden', () => {
      const older = DASHBOARD_MODULE_KEYS.filter(
        (key) => key !== 'shared_garden',
      ).reverse();
      const preferences = {
        items: older.map((moduleKey) => ({
          moduleKey,
          visible: moduleKey !== 'keepsake',
        })),
      } as DashboardModulePreferenceList;
      const ordered = orderedDashboardModuleKeys(preferences);
      expect(ordered.filter((key) => key !== 'shared_garden')).toEqual([
        'relationship_presence',
        ...older.filter((key) => key !== 'relationship_presence'),
      ]);
      expect(ordered).toContain('shared_garden');
      expect(isDashboardModuleVisible(preferences, 'keepsake')).toBe(false);
      expect(isDashboardModuleVisible(preferences, 'shared_garden')).toBe(
        false,
      );
      const reordered = withDashboardModuleOrder(preferences, ordered);
      expect(
        reordered.items.find((item) => item.moduleKey === 'shared_garden'),
      ).toEqual({ moduleKey: 'shared_garden', visible: false });
    });

    it('defaults to visible when the module has no explicit override', () => {
      expect(isDashboardModuleVisible({ items: [] }, 'keepsake')).toBe(true);
    });

    it('respects an explicit hidden override', () => {
      expect(
        isDashboardModuleVisible(withVisibility('keepsake', false), 'keepsake'),
      ).toBe(false);
    });

    it('respects an explicit shown override', () => {
      expect(
        isDashboardModuleVisible(withVisibility('keepsake', true), 'keepsake'),
      ).toBe(true);
    });

    it('is scoped to the exact module key, not a sibling module', () => {
      expect(
        isDashboardModuleVisible(
          withVisibility('keepsake', false),
          'recent_shared',
        ),
      ).toBe(true);
    });
  });
});
