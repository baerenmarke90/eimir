import { matchRoutes } from 'react-router-dom';
import { expect, it } from 'vitest';
import app from '../App.tsx?raw';
import privateArea from '../components/PrivateAreaProductPage.tsx?raw';
import { ONCE_CREATE_ROUTE, ONCE_ROUTE } from './onceMessages';
import { PLAN_SHORT_LINK_ROUTE_PATTERN } from './planShortLink';
import * as routes from './routes';

/** Paths that a loop or a template builds; the source cannot name them. */
const BUILT: Readonly<Record<string, readonly string[]>> = {
  path: [routes.STORY_RECAPS_ROUTE, routes.RECAP_DETAIL_ROUTE_PATTERN],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source of App.
  "`${kind === 'happiness' ? HAPPINESS_ROUTE : TIME_TRAVEL_ROUTE}${suffix}`": [
    routes.HAPPINESS_ROUTE,
    `${routes.HAPPINESS_ROUTE}/new`,
    routes.TIME_TRAVEL_ROUTE,
    `${routes.TIME_TRAVEL_ROUTE}/new`,
  ],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source of App.
  '`${from}/*`': routes.LEGACY_ROUTE_REWRITES.map(({ from }) => `${from}/*`),
  from: routes.LEGACY_ROUTE_REWRITES.map(({ from }) => from),
};

const known: Record<string, unknown> = {
  ...routes,
  ONCE_CREATE_ROUTE,
  ONCE_ROUTE,
  PLAN_SHORT_LINK_ROUTE_PATTERN,
};

function resolve(expression: string): readonly string[] {
  const built = BUILT[expression];
  if (built) return built;
  const root = /^appRoutePath\('(\w+)'\)$/.exec(expression)?.[1];
  if (root) return [routes.appRoutePath(root as routes.AppRouteId)];
  const source = expression.startsWith('`')
    ? expression
        .slice(1, -1)
        .replace(/\$\{(\w+)\}/g, (_, name: string) => String(known[name]))
    : String(known[expression]);
  if (source.includes('undefined'))
    throw new Error(`Unknown route expression: ${expression}`);
  return [source];
}

/** Every `<Route>` of a source, and whether it only leads somewhere else. */
function declared(source: string, base = '') {
  return source
    .split(/<Route\b(?!s)/)
    .slice(1)
    .flatMap((text) => {
      const [, literal, expression] =
        /\bpath=(?:"([^"]*)"|\{([\s\S]*?)\}\s+element=)/.exec(text) ?? [];
      const element = /\belement=\{\s*(?:<(\w*)|null)/.exec(text);
      if (!element) throw new Error(`Route without element: ${text}`);
      const paths = /^\s+index\b/.test(text)
        ? ['']
        : literal !== undefined
          ? [literal]
          : resolve((expression ?? '').trim());
      return paths.map((path) => ({
        path: base ? `${base}/${path}`.replace(/\/$/, '') : path,
        redirect: /^(?:Navigate|\w+Redirect)$/.test(element[1] ?? ''),
      }));
    });
}

const nested: readonly string[] = [
  routes.MORE_SETTINGS_CATEGORY_ROUTE_PATTERN,
  routes.APPEARANCE_PAGE_ROUTE_PATTERN,
  `${routes.MORE_PEOPLE_ROUTE}/*`,
  `${routes.MORE_PRIVATE_ROUTE}/*`,
];
const inventory = [
  ...declared(app).filter(({ path }) => !nested.includes(path)),
  ...routes.SETTINGS_CATEGORY_IDS.map((id) => ({
    path: routes.settingsCategoryPath(id),
    redirect: routes.movedSettingsCategory(id) !== null,
  })),
  ...routes.APPEARANCE_PAGE_IDS.map((id) => ({
    path: routes.appearancePagePath(id),
    redirect: false,
  })),
  // The shell shows the games itself.
  { path: routes.appRoutePath('games'), redirect: false },
  // The people page reads the rest of its address itself.
  ...['', '/new', '/:personId', '/:personId/edit'].map((rest) => ({
    path: `${routes.MORE_PEOPLE_ROUTE}${rest}`,
    redirect: false,
  })),
  ...declared(privateArea, routes.MORE_PRIVATE_ROUTE),
];
const table = inventory.map(({ path, redirect }) => ({
  path,
  handle: { redirect },
}));

const subpages = inventory
  .filter(({ path, redirect }) => !redirect && !path.includes('*'))
  .map(({ path }) => path.replace(/:\w+/g, 'x'))
  .filter((path) => routes.primaryTabIndex(path) < 0);

it('covers the whole route inventory', () => {
  expect(subpages.length).toBeGreaterThan(50);
  expect(subpages).toContain(routes.PARTNER_LOCATION_SETTINGS_ROUTE);
  expect(subpages).toContain('/more/private/notes');
});

it.each(subpages)('%s has a parent that is a page, not a redirect', (path) => {
  const parent = routes.subpageParentPath(path).replace(/[?#].*$/, '');
  const match = matchRoutes(table, parent)?.at(-1);
  expect(match, parent).toBeTruthy();
  expect(
    match?.route.handle.redirect,
    `${parent} is ${match?.route.path}`,
  ).toBe(false);
});
