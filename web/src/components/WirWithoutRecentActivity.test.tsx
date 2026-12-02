import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { SharedNotesApi } from '../api/generated/apis/SharedNotesApi';
import type { ActivityItem } from '../api/generated/models/ActivityItem';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { dashboardPreferencesQueryKey } from '../client/dashboardPreferences';
import type { M4ProductApis } from '../client/m4Product';
import {
  notificationUnreadCountQueryKey,
  wirNoticesQueryKey,
} from '../client/notificationQueries';
import { TodayPage } from './TodayPage';

const SPACE = 'space-1';
const ME = 'account-1';
const PARTNER = { id: 'partner-1', displayName: 'Lea' };

function entry(
  name: string,
  minutesAgo: number,
  values: Partial<ActivityItem> = {},
): ActivityItem {
  const at = new Date(Date.now() - minutesAgo * 60_000);
  return {
    id: `event-${name}`,
    sourceEventId: `source-${name}`,
    kind: 'CHAPTER_CREATED',
    actorId: PARTNER.id,
    actor: { ...PARTNER, isFormerMember: false },
    targetType: 'CHAPTER',
    targetId: `id-${name}`,
    target: { targetType: 'CHAPTER', targetId: `id-${name}`, title: name },
    photo: null,
    createdAt: at,
    occurredAt: at,
    ...values,
  } as ActivityItem;
}

/** The one loaded page, newest first. */
const PAGE = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'].map((name, index) =>
  entry(name, (index + 1) * 3 * 24 * 60),
);

const note = (id: string) => ({
  id,
  title: `note ${id}`,
  blocks: [],
  body: '',
  wirTitleOnly: true,
  capabilities: { canEdit: false },
  creator: PARTNER,
  editor: PARTNER,
  editedAt: new Date(),
  createdAt: new Date(),
});

function render({
  items = PAGE,
  notices,
  unread = notices?.length,
  pinned,
  hidden = [],
}: {
  items?: ActivityItem[];
  notices?: { id: string; kind: string; targetId: string }[];
  unread?: number | 'pending';
  pinned?: string[] | 'pending';
  hidden?: string[];
} = {}): string {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  client.setQueryData(['m5-s5', 'dashboard', SPACE], {
    space: { id: SPACE, partner: PARTNER },
    relationshipDuration: null,
    upcoming: [],
    recentShared: [],
    retrospective: null,
    viewerLocalDate: new Date(),
  });
  client.setQueryData(['m5-s5', 'activity', SPACE, ME, 'shared'], {
    pages: [{ items, nextCursor: null }],
    pageParams: [null],
  });
  client.setQueryData(dashboardPreferencesQueryKey(ME, SPACE), {
    items: hidden.map((moduleKey) => ({ moduleKey, visible: false })),
  });
  if (typeof unread === 'number')
    client.setQueryData(notificationUnreadCountQueryKey(SPACE), {
      unreadCount: unread,
    });
  if (notices)
    client.setQueryData(wirNoticesQueryKey(SPACE), {
      items: notices.map((item) => ({ ...item, targetType: 'CHAPTER' })),
    });
  if (Array.isArray(pinned))
    client.setQueryData(authorSummaryQueryKeys.sharedNoteWir(SPACE), {
      items: pinned.map(note),
      hasMore: false,
    });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TodayPage
          apis={
            {
              notifications: unread === undefined ? undefined : {},
            } as unknown as M4ProductApis
          }
          spaceId={SPACE}
          account={{ id: ME, displayName: 'Alex' }}
          sharedNotesApi={pinned ? ({} as SharedNotesApi) : undefined}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const start = html.indexOf('today-section-recent');
  return start < 0 ? '' : html.slice(start, html.indexOf('</section>', start));
}

describe('the last activities left Wir for the news page', () => {
  it('shows no list of the last activities on Wir', () => {
    expect(render()).toBe('');
    expect(render({ notices: [], unread: 0 })).toBe('');
  });
});
