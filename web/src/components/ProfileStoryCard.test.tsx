// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MilestonesApi } from '../api/generated/apis/MilestonesApi';
import { PeopleApi } from '../api/generated/apis/PeopleApi';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import { spaceEntitlementQueryKey } from '../client/spaceEntitlement';
import { i18n } from '../i18n';
import { ProfileStoryCard } from './ProfileStoryCard';

const DAY = 86_400_000;
const inDays = (days: number) =>
  new Date(
    Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    ) +
      days * DAY,
  );

let dates: ReturnType<typeof vi.spyOn>;
let milestones: ReturnType<typeof vi.spyOn>;

function occasion(days: number, visibility = 'SHARED') {
  return {
    id: `date-${days}`,
    label: 'A day for us',
    date: inDays(days),
    repeats: 'NONE',
    visibility,
  } as never;
}

function setup({
  pro = true,
  occasions = [] as never[],
  startedOn = '2023-09-09',
  showDuration = true,
}: {
  pro?: boolean | null;
  occasions?: never[];
  startedOn?: string;
  showDuration?: boolean;
} = {}) {
  dates.mockResolvedValue(occasions);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (pro !== null)
    client.setQueryData(spaceEntitlementQueryKey('me', 'space-1'), {
      capabilities: pro ? ['relationship.passport'] : [],
    });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ProfileStoryCard
          apiBaseUrl="http://api.example.test"
          accessToken="token"
          account={{ id: 'me', displayName: 'Lea' }}
          spaceId="space-1"
          profilesApi={
            {
              getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet:
                async () => ({ birthday: null }),
            } as unknown as ProfilesApi
          }
          partner={{ id: 'partner', name: 'Alex' }}
          start={{ startedOn, showDuration }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const next = (count: number) => i18n.t('profiles.storyNext', { count });
const teaser = () => i18n.t('profiles.storyTeaser');
const value = () => document.querySelector('.story-ring-value');
const mark = () => document.querySelector('.pro-mark');

describe('the way from the profile to the story', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
    dates = vi.spyOn(
      PeopleApi.prototype,
      'listImportantDatesApiV1SpacesSpaceIdImportantDatesGet',
    );
    milestones = vi
      .spyOn(MilestonesApi.prototype, 'listMilestones')
      .mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('tells Free what is waiting and reads nothing of it', () => {
    setup({ pro: false });
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/story/our-story',
    );
    expect(screen.getByText(teaser())).toBeTruthy();
    expect(mark()).not.toBeNull();
    expect(value()).toBeNull();
    expect(dates).not.toHaveBeenCalled();
    expect(milestones).not.toHaveBeenCalled();
  });

  it('claims nothing while the plan is unknown', () => {
    setup({ pro: null });
    expect(screen.getByText(teaser())).toBeTruthy();
    expect(mark()).toBeNull();
    expect(dates).not.toHaveBeenCalled();
  });

  it('shows with Pro how near the next chapter is', async () => {
    setup({ occasions: [occasion(5), occasion(3)] });
    await screen.findByText(next(3));
    expect(value()).not.toBeNull();
    expect(mark()).toBeNull();
  });

  it('names the day itself', async () => {
    setup({ occasions: [occasion(0)] });
    await screen.findByText(i18n.t('profiles.storyToday'));
  });

  it('never counts down to an own private date', async () => {
    setup({ occasions: [occasion(2, 'PRIVATE'), occasion(4)] });
    await screen.findByText(next(4));
    expect(screen.queryByText(next(2))).toBeNull();
  });

  it('waits for every date instead of jumping to a nearer one', async () => {
    let answer = (_: unknown) => {};
    milestones.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    setup({ occasions: [occasion(3)] });
    await waitFor(() => expect(dates).toHaveBeenCalled());
    expect(screen.getByText(teaser())).toBeTruthy();
    answer({ items: [], nextCursor: null, hasMore: false });
    await screen.findByText(next(3));
  });

  it.each([{ showDuration: false }, { startedOn: '' }])(
    'has no count without a shown time together %o',
    async (start) => {
      setup({ ...start, occasions: [occasion(3)] });
      await waitFor(() => expect(dates).toHaveBeenCalled());
      expect(screen.getByText(teaser())).toBeTruthy();
      expect(value()).toBeNull();
    },
  );
});
