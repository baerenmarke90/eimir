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
import { i18n } from '../i18n';
import m5s5 from '../i18n/locales/m5s5';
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

const names = (html: string) =>
  [...html.matchAll(/class="activity-title">([^<]*)/g)].map(([, name]) => name);

describe('the last activities on Wir', () => {
  it('shows at most three rows on one surface, without a day heading', () => {
    const html = render();
    expect(names(html)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(html.match(/class="activity-rows"/g)).toHaveLength(1);
    expect(html.match(/<h2/g)).toHaveLength(1);
    expect(html).not.toContain('activity-card');
  });

  it('says who did what and when, in relative time', () => {
    const html = render({ items: [entry('Alpha', 24 * 60)] });
    expect(html).toContain(
      `Lea ${m5s5.activityAction.CHAPTER_CREATED} · <time`,
    );
    expect(html).toContain(`>${i18n.t('m5s5.common.yesterday')}</time>`);
  });

  it('speaks to the own person', () => {
    const html = render({
      items: [
        entry('Alpha', 5, {
          actorId: ME,
          actor: { id: ME, displayName: 'Alex', isFormerMember: false },
        } as Partial<ActivityItem>),
      ],
    });
    expect(html).toContain(
      `${m5s5.activity.you} ${m5s5.activityActionOwn.CHAPTER_CREATED}`,
    );
  });

  it('keeps the concealed title and its lock', () => {
    const html = render({
      items: [
        entry('Alpha', 5, {
          target: {
            targetType: 'PLAN',
            targetId: 'id-Alpha',
            title: 'Something nice',
            concealed: true,
          },
        } as Partial<ActivityItem>),
      ],
    });
    expect(html).toContain('discreet-lock');
  });

  it('counts a bundle as one row and shows a picture only as a motif', () => {
    const at = new Date();
    const place = (name: string) =>
      entry(name, 0, {
        kind: 'PLACE_CREATED',
        targetType: 'PLACE',
        occurredAt: at,
      });
    const memory = entry('Photo', 1, {
      kind: 'MEMORY_CREATED',
      targetType: 'MEMORY',
      photo: {
        kind: 'MEMORY',
        momentId: 'id-Photo',
        attachmentId: 'a',
        hasThumbnail: true,
      },
    } as Partial<ActivityItem>);
    const html = render({
      items: [place('One'), place('Two'), memory, ...PAGE],
    });
    expect(html.match(/class="activity-row"/g)).toHaveLength(3);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('activity-featured');
    expect(html).not.toContain('Bravo');
  });

  it('leaves out what a circle shows and moves older entries up', () => {
    const html = render({
      notices: [
        { id: 'n1', kind: 'COLLECTION_SENT', targetId: 'id-Alpha' },
        { id: 'n2', kind: 'COMMENT_CREATED', targetId: 'id-Bravo' },
        { id: 'n3', kind: 'WISH_DATE_PROPOSED', targetId: 'id-Charlie' },
      ],
    });
    expect(names(html)).toEqual(['Delta', 'Echo']);
  });

  it('leaves out what a pinned note shows', () => {
    expect(names(render({ pinned: ['id-Bravo'] }))).toEqual([
      'Alpha',
      'Charlie',
      'Delta',
    ]);
  });

  it('never compares titles', () => {
    const html = render({
      items: [entry('note other', 5)],
      pinned: ['other'],
    });
    expect(names(html)).toEqual(['note other']);
  });

  it('leaves nothing out for a module that is hidden', () => {
    const html = render({
      notices: [{ id: 'n1', kind: 'COLLECTION_SENT', targetId: 'id-Alpha' }],
      pinned: ['id-Bravo'],
      hidden: ['new_for_you', 'pinned_note'],
    });
    expect(names(html)).toEqual(['Alpha', 'Bravo', 'Charlie']);
  });

  it('is absent when everything shows above', () => {
    expect(render({ items: PAGE.slice(0, 1), pinned: ['id-Alpha'] })).toBe('');
  });

  it('waits for the notices and the pinned notes instead of jumping', () => {
    expect(render({ unread: 'pending' })).toBe('');
    expect(render({ unread: 1 })).toBe('');
    expect(render({ pinned: 'pending' })).toBe('');
  });

  it('does not wait for a hidden module', () => {
    expect(
      names(
        render({
          unread: 'pending',
          pinned: 'pending',
          hidden: ['new_for_you', 'pinned_note'],
        }),
      ),
    ).toHaveLength(3);
  });
});
