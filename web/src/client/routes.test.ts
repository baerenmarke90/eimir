import {
  APP_ROUTES,
  activeNavigationArea,
  appRoutePath,
  CHAPTER_CREATE_ROUTE,
  CHAPTER_DETAIL_ROUTE_PATTERN,
  COLLECTION_DETAIL_ROUTE_PATTERN,
  chapterDetailPath,
  collectionDetailPath,
  DEFAULT_APP_ROUTE,
  GAMES_MOMENTS_ROUTE,
  GAMES_PICTURE_PING_PONG_ROUTE,
  GAMES_WISH_DETECTIVE_ROUTE,
  HEART_MOMENT_CREATE_ROUTE,
  HEART_MOMENT_DETAIL_ROUTE_PATTERN,
  HEART_MOMENT_EDIT_ROUTE_PATTERN,
  heartMomentDetailPath,
  heartMomentEditPath,
  MEMORY_CREATE_ROUTE,
  MEMORY_DETAIL_ROUTE_PATTERN,
  MEMORY_EDIT_ROUTE_PATTERN,
  MILESTONE_CREATE_ROUTE,
  MILESTONE_DETAIL_ROUTE_PATTERN,
  MILESTONE_EDIT_ROUTE_PATTERN,
  MORE_NOTIFICATIONS_ROUTE,
  MORE_PASSPORT_ROUTE,
  MORE_PEOPLE_ROUTE,
  MORE_PRIVATE_ROUTE,
  MORE_PROFILE_ROUTE,
  MORE_SETTINGS_CATEGORY_ROUTE_PATTERN,
  MORE_SETTINGS_ROUTE,
  memoryDetailPath,
  memoryEditPath,
  milestoneDetailPath,
  milestoneEditPath,
  PLACE_DETAIL_ROUTE_PATTERN,
  PLAN_CREATE_ROUTE,
  PLAN_DETAIL_ROUTE_PATTERN,
  PRIMARY_APP_ROUTES,
  placeDetailPath,
  planDetailPath,
  planPathFromCalendarLink,
  recapDetailPath,
  rewriteLegacyPath,
  SEARCH_ROUTE,
  SETTINGS_CATEGORY_ROUTES,
  STORY_OURS_ROUTE,
  STORY_RECAPS_ROUTE,
  settingsCategoryIdFromHash,
  settingsCategoryPath,
  stickyNavigationArea,
  subpageParentPath,
  WISH_CREATE_ROUTE,
  WISH_DETAIL_ROUTE_PATTERN,
  wishDetailPath,
} from './routes';

describe('primary navigation', () => {
  it('keeps five primary destinations while preserving the stable Games route', () => {
    expect(PRIMARY_APP_ROUTES.map((route) => route.id)).toEqual([
      'today',
      'story',
      'plan',
      'shared',
      'more',
    ]);
    expect(PRIMARY_APP_ROUTES).toHaveLength(5);
    expect(APP_ROUTES.map((route) => route.id)).toEqual([
      'today',
      'story',
      'plan',
      'games',
      'shared',
      'more',
    ]);
    expect(DEFAULT_APP_ROUTE).toBe('/today');
  });

  it('resolves primary route paths from stable ids', () => {
    expect(appRoutePath('today')).toBe('/today');
    expect(appRoutePath('story')).toBe('/story');
    expect(appRoutePath('plan')).toBe('/plan');
    expect(appRoutePath('games')).toBe('/games');
    // Lists are the home of Gemeinsam; Notes are its peer view.
    expect(appRoutePath('shared')).toBe('/more/collections');
    expect(GAMES_MOMENTS_ROUTE).toBe('/games/our-moments');
    expect(GAMES_WISH_DETECTIVE_ROUTE).toBe('/games/wish-detective');
    expect(GAMES_PICTURE_PING_PONG_ROUTE).toBe('/games/picture-ping-pong');
    expect(appRoutePath('more')).toBe('/more');
  });

  it('keeps destinations with sub-routes active inside them', () => {
    const withSubRoutes = APP_ROUTES.filter((route) => !route.end).map(
      (route) => route.id,
    );
    expect(withSubRoutes).toEqual([
      'today',
      'story',
      'plan',
      'games',
      'shared',
      'more',
    ]);
  });

  it('keeps Games out of the primary shell while preserving its canonical route', () => {
    const primaryPaths: readonly string[] = PRIMARY_APP_ROUTES.map(
      (route) => route.path,
    );
    expect(primaryPaths).not.toContain('/games');
    expect(primaryPaths).not.toContain('/discover');
    expect(appRoutePath('games')).toBe('/games');
  });

  it('keeps Search and News out of primary navigation', () => {
    const paths: readonly string[] = APP_ROUTES.map((route) => route.path);
    expect(paths).not.toContain(SEARCH_ROUTE);
    expect(paths).not.toContain(MORE_NOTIFICATIONS_ROUTE);
    expect(SEARCH_ROUTE).toBe('/search');
    expect(MORE_NOTIFICATIONS_ROUTE).toBe('/more/notifications');
  });

  it('places non-primary areas under More', () => {
    for (const path of [
      MORE_PEOPLE_ROUTE,
      MORE_NOTIFICATIONS_ROUTE,
      MORE_PROFILE_ROUTE,
      MORE_PRIVATE_ROUTE,
    ]) {
      expect(path.startsWith('/more/')).toBe(true);
    }
  });
});

describe('settings category routes', () => {
  it('keeps focused settings tasks below the named Settings destination', () => {
    expect(MORE_SETTINGS_ROUTE).toBe('/more/settings');
    expect(MORE_SETTINGS_CATEGORY_ROUTE_PATTERN).toBe(
      '/more/settings/:settingsCategory',
    );
    expect(SETTINGS_CATEGORY_ROUTES).toEqual({
      relationship: '/more/settings/relationship',
      shared: '/more/settings/shared',
      notifications: '/more/settings/notifications',
      today: '/more/settings/today',
      memories: '/more/settings/memories',
      appearance: '/more/settings/appearance',
      app: '/more/settings/app',
      media: '/more/settings/media',
      calendar: '/more/settings/calendar',
      data: '/more/settings/data',
      account: '/more/settings/account',
      updates: '/more/settings/updates',
    });
    expect(settingsCategoryPath('appearance')).toBe(
      '/more/settings/appearance',
    );
  });

  it('maps shipped settings hashes onto focused category routes', () => {
    expect(settingsCategoryIdFromHash('#settings-connection')).toBe(
      'relationship',
    );
    expect(settingsCategoryIdFromHash('#settings-notifications')).toBe(
      'notifications',
    );
    expect(settingsCategoryIdFromHash('#settings-dashboard')).toBe('today');
    expect(settingsCategoryIdFromHash('#settings-appearance')).toBe(
      'appearance',
    );
    expect(settingsCategoryIdFromHash('#settings-data')).toBe('data');
    expect(settingsCategoryIdFromHash('#settings-account')).toBe('account');
    expect(settingsCategoryIdFromHash('#unknown')).toBeNull();
  });
});

describe('content deep links', () => {
  it('builds encoded Story content paths under the Story area', () => {
    expect(MEMORY_CREATE_ROUTE).toBe('/story/memories/new');
    expect(MEMORY_DETAIL_ROUTE_PATTERN).toBe('/story/memories/:memoryId');
    expect(MEMORY_EDIT_ROUTE_PATTERN).toBe('/story/memories/:memoryId/edit');
    expect(memoryDetailPath('memory/with slash')).toBe(
      '/story/memories/memory%2Fwith%20slash',
    );
    expect(memoryEditPath('memory-1')).toBe('/story/memories/memory-1/edit');

    expect(HEART_MOMENT_CREATE_ROUTE).toBe('/story/heart-moments/new');
    expect(HEART_MOMENT_DETAIL_ROUTE_PATTERN).toBe(
      '/story/heart-moments/:heartMomentId',
    );
    expect(HEART_MOMENT_EDIT_ROUTE_PATTERN).toBe(
      '/story/heart-moments/:heartMomentId/edit',
    );
    expect(heartMomentDetailPath('heart/moment')).toBe(
      '/story/heart-moments/heart%2Fmoment',
    );
    expect(heartMomentEditPath('heart-1')).toBe(
      '/story/heart-moments/heart-1/edit',
    );

    expect(MILESTONE_CREATE_ROUTE).toBe('/story/milestones/new');
    expect(MILESTONE_DETAIL_ROUTE_PATTERN).toBe(
      '/story/milestones/:milestoneId',
    );
    expect(MILESTONE_EDIT_ROUTE_PATTERN).toBe(
      '/story/milestones/:milestoneId/edit',
    );
    expect(milestoneDetailPath('mile/stone')).toBe(
      '/story/milestones/mile%2Fstone',
    );
    expect(milestoneEditPath('milestone-1')).toBe(
      '/story/milestones/milestone-1/edit',
    );
  });

  it('builds encoded planning deep links under the Plan area', () => {
    expect(WISH_CREATE_ROUTE).toBe('/plan/wishes/new');
    expect(PLAN_CREATE_ROUTE).toBe('/plan/plans/new');
    expect(WISH_DETAIL_ROUTE_PATTERN).toBe('/plan/wishes/:wishId');
    expect(PLAN_DETAIL_ROUTE_PATTERN).toBe('/plan/plans/:planId');
    expect(PLACE_DETAIL_ROUTE_PATTERN).toBe('/plan/places/:placeId');
    expect(CHAPTER_CREATE_ROUTE).toBe('/plan/chapters/new');
    expect(CHAPTER_DETAIL_ROUTE_PATTERN).toBe('/plan/chapters/:chapterId');
    expect(COLLECTION_DETAIL_ROUTE_PATTERN).toBe(
      '/plan/collections/:collectionId',
    );
    expect(wishDetailPath('wish/one')).toBe('/plan/wishes/wish%2Fone');
    expect(planDetailPath('plan one')).toBe('/plan/plans/plan%20one');
    expect(placeDetailPath('place-1')).toBe('/plan/places/place-1');
    expect(chapterDetailPath('chapter-1')).toBe('/plan/chapters/chapter-1');
    expect(collectionDetailPath('collection-1')).toBe(
      '/plan/collections/collection-1',
    );
  });

  it('expands a calendar short link into the existing Plan detail path', () => {
    const shortPath = '/p/_-7dzLuqSZiId2ZVRDMiEQ';
    const target = '/plan/plans/ffeeddcc-bbaa-4998-8877-665544332211';
    expect(planPathFromCalendarLink(shortPath)).toBe(target);
    expect(planPathFromCalendarLink(`${shortPath}/`)).toBe(target);
    expect(planPathFromCalendarLink(`${shortPath}/edit`)).toBeNull();
    expect(planPathFromCalendarLink('/p/new')).toBeNull();
    expect(planPathFromCalendarLink(`/other${shortPath}`)).toBeNull();
    expect(planPathFromCalendarLink(target)).toBeNull();
  });

  it('treats Activity as a More destination for its shell Back fallback', () => {
    expect(subpageParentPath('/more/notes/new')).toBe('/more/notes');
    expect(subpageParentPath('/more/notes/note-1')).toBe('/more/notes');
    expect(subpageParentPath('/more/notes/note-1/edit')).toBe(
      '/more/notes/note-1',
    );
    expect(subpageParentPath('/more/notes')).toBe('/more');
    // The private root redirects to Notes, so its sections must leave for More.
    for (const section of [
      'notes',
      'gift-ideas',
      'collections',
      'partner-notes',
    ])
      expect(subpageParentPath(`/more/private/${section}`)).toBe('/more');
    expect(subpageParentPath('/more/private/notes/n1')).toBe(
      '/more/private/notes',
    );
    expect(subpageParentPath(MORE_NOTIFICATIONS_ROUTE)).toBe('/more');
    expect(subpageParentPath('/today/only-you/x')).toBe('/today');
  });

  it('keeps Mehr highlighted on Momente pages opened from Mehr (#2063)', () => {
    expect(stickyNavigationArea('more', '/story/chapters')).toBe('more');
    expect(stickyNavigationArea('more', '/story/years/2026')).toBe('more');
    expect(stickyNavigationArea('more', '/plan/chapters/c1')).toBe('more');
    expect(stickyNavigationArea('more', '/story')).toBe('story');
    expect(stickyNavigationArea('story', '/story/chapters')).toBe('story');
    expect(stickyNavigationArea('today', '/story/photos')).toBe('story');
    expect(stickyNavigationArea(null, '/story/photos')).toBe('story');
    expect(stickyNavigationArea('more', '/plan')).toBe('plan');
  });

  it('resolves active navigation area with corrected domain semantics', () => {
    expect(activeNavigationArea('/today')).toBe('today');
    expect(activeNavigationArea(MORE_NOTIFICATIONS_ROUTE)).toBe('more');
    expect(activeNavigationArea('/story')).toBe('story');
    expect(activeNavigationArea('/story/chapters')).toBe('story');
    expect(activeNavigationArea('/plan/chapters/c1')).toBe('story');
    expect(activeNavigationArea('/games')).toBe('more');
    expect(activeNavigationArea('/games/our-moments')).toBe('more');
    expect(activeNavigationArea('/games/wish-detective')).toBe('more');
    expect(activeNavigationArea('/more')).toBe('more');
    expect(activeNavigationArea('/more/places')).toBe('more');
    expect(activeNavigationArea('/plan/places/p1')).toBe('more');
    expect(activeNavigationArea('/more/collections')).toBe('shared');
    expect(activeNavigationArea('/more/collections/new')).toBe('shared');
    expect(activeNavigationArea('/plan/collections/k1')).toBe('shared');
    expect(activeNavigationArea('/more/notes')).toBe('shared');
    expect(activeNavigationArea('/more/notes/n1/edit')).toBe('shared');
    expect(activeNavigationArea('/more/people')).toBe('more');
    expect(activeNavigationArea('/more/private/notes')).toBe('more');
    expect(activeNavigationArea('/plan')).toBe('plan');
    expect(activeNavigationArea('/plan/plans/p1')).toBe('plan');
    expect(activeNavigationArea('/plan/wishes/w1')).toBe('plan');
  });
});

describe('legacy paths', () => {
  it('rewrites every destination that moved', () => {
    expect(rewriteLegacyPath('/dashboard')).toBe('/today');
    // Activity and the notifications became one page, Neues.
    expect(rewriteLegacyPath('/activity')).toBe('/more/notifications');
    expect(rewriteLegacyPath('/today/activity')).toBe('/more/notifications');
    expect(rewriteLegacyPath('/planning')).toBe('/plan');
    expect(rewriteLegacyPath('/people')).toBe('/more/people');
    expect(rewriteLegacyPath('/notifications')).toBe('/more/notifications');
    expect(rewriteLegacyPath('/profile')).toBe('/more/profile');
  });

  it('sends the former More passport address to the couple story page', () => {
    expect(STORY_OURS_ROUTE).toBe('/story/our-story');
    expect(rewriteLegacyPath(MORE_PASSPORT_ROUTE)).toBe(STORY_OURS_ROUTE);
    expect(rewriteLegacyPath('/more/passport')).toBe('/story/our-story');
    expect(rewriteLegacyPath('/more/passport-notes')).toBeNull();
    // The destination is current: it is not rewritten again and keeps the
    // Momente tab active like the recap library next to it.
    expect(rewriteLegacyPath(STORY_OURS_ROUTE)).toBeNull();
    expect(rewriteLegacyPath(STORY_RECAPS_ROUTE)).toBeNull();
    expect(activeNavigationArea(STORY_OURS_ROUTE)).toBe('story');
    expect(activeNavigationArea(STORY_RECAPS_ROUTE)).toBe('story');
  });

  it('keeps shared recap reader links from More opening the reader', () => {
    expect(rewriteLegacyPath('/more/passport/edition-1')).toBe(
      recapDetailPath('edition-1'),
    );
    expect(recapDetailPath('edition-1')).toBe('/story/recaps/edition-1');
  });

  it('keeps shared content deep links working', () => {
    expect(rewriteLegacyPath('/memory/memory-1')).toBe(
      '/story/memories/memory-1',
    );
    expect(rewriteLegacyPath('/memory/memory-1/edit')).toBe(
      '/story/memories/memory-1/edit',
    );
    expect(rewriteLegacyPath('/memory/new')).toBe('/story/memories/new');
    expect(rewriteLegacyPath('/heart-moment/heart-1')).toBe(
      '/story/heart-moments/heart-1',
    );
    expect(rewriteLegacyPath('/milestone/milestone-1')).toBe(
      '/story/milestones/milestone-1',
    );
    expect(rewriteLegacyPath('/planning/wishes/wish-1')).toBe(
      '/plan/wishes/wish-1',
    );
    expect(rewriteLegacyPath('/private/notes/note-1')).toBe(
      '/more/private/notes/note-1',
    );
  });

  it('only replaces whole leading segments', () => {
    // A path that merely starts with the same letters is not a legacy path.
    expect(rewriteLegacyPath('/memory-of-us')).toBeNull();
    expect(rewriteLegacyPath('/planningboard')).toBeNull();
  });

  it('leaves current paths untouched', () => {
    for (const path of [
      '/today',
      '/story',
      '/plan',
      '/games',
      '/more',
      '/search',
      '/story/memories/memory-1',
      '/more/private/notes/note-1',
    ]) {
      expect(rewriteLegacyPath(path)).toBeNull();
    }
  });
});
