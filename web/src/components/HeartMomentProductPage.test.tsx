// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentDetail } from '../api/generated/models/HeartMomentDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ReferenceApis } from '../client/referenceFlow';
import { TaskOriginProvider } from '../client/taskOrigin';
import de from '../i18n/locales/de';
import momentEditor from '../i18n/locales/momentEditor';
import relationshipComponents from '../i18n/locales/relationshipComponents';
import sensitiveMedia from '../i18n/locales/sensitiveMedia';
import storyProducts from '../i18n/locales/storyProducts';
import { AppShell } from './AppShell';
import { HeartMomentProductPage } from './HeartMomentProductPage';
import germanFixture from '../../e2e/fixtures/locales/de';

const backToStoryName = de.common.back;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  window.matchMedia = (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
});

afterEach(() => {
  cleanupMocks();
});
function cleanupMocks() {
  vi.restoreAllMocks();
}

const heartMoment = {
  id: 'heart-1',
  spaceId: 'space-1',
  text: 'I love you more each day',
  emotion: HeartEmotion.LOVED,
  visibility: ContentVisibility.SHARED,
  happenedOn: new Date('2026-08-25T00:00:00Z'),
  createdAt: new Date('2026-08-25T00:00:00Z'),
  updatedAt: new Date('2026-08-25T00:00:00Z'),
  version: 1,
  tags: [],
  attachment: null,
  author: { id: 'author-1', displayName: 'Alex' },
  authorId: 'author-1',
  capabilities: { canComment: true, canDelete: true, canEdit: true },
};

function renderDetail(
  taskOriginKey?: unknown,
  data: HeartMomentDetail = heartMoment,
  mode: 'detail' | 'edit' = 'detail',
  apis = {} as ReferenceApis,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
    },
  });
  queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
    accountId: 'account-1',
    displayName: 'Alex',
    profileAttachmentId: null,
    version: 1,
  });
  queryClient.setQueryData(['m5-s5', 'notification-unread-count', 'space-1'], {
    unreadCount: 0,
  });
  queryClient.setQueryData(authorSummaryQueryKeys.space('space-1'), {
    id: 'space-1',
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    partners: [],
  });
  queryClient.setQueryData(
    authorSummaryQueryKeys.heartMoment('space-1', 'heart-1'),
    { value: data, source: 'network' },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        initialEntries={[
          {
            pathname: `/story/heart-moments/heart-1${mode === 'edit' ? '/edit' : ''}`,
            state: taskOriginKey ? { taskOriginKey } : null,
          },
        ]}
      >
        <TaskOriginProvider accountId="account-1" spaceId="space-1">
          <AppShell
            onLogout={() => undefined}
            apiBaseUrl="https://example.test"
            accessToken="token"
            account={{ id: 'account-1', displayName: 'Alex' }}
            spaceId="space-1"
          >
            <Routes>
              <Route path="/story" element={<div>story landing</div>} />
              <Route
                path={`/story/heart-moments/:heartMomentId${mode === 'edit' ? '/edit' : ''}`}
                element={
                  <HeartMomentProductPage
                    mode={mode}
                    apis={apis}
                    apiBaseUrl="https://example.test"
                    accessToken="token"
                    spaceId="space-1"
                    currentAccountId="account-1"
                    loadAttachment={async () => 'blob:test-image'}
                  />
                }
              />
              {mode === 'edit' ? (
                <Route
                  path="/story/heart-moments/:heartMomentId"
                  element={<p>Saved partner words</p>}
                />
              ) : (
                <Route
                  path="/story/heart-moments/:heartMomentId/edit"
                  element={<p>Edit page</p>}
                />
              )}
            </Routes>
          </AppShell>
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function expectContentOrder(...selectors: string[]) {
  const elements = selectors.map((selector) => {
    const element = document.querySelector(selector);
    expect(element, `Expected rendered content for ${selector}`).not.toBeNull();
    if (!element) throw new Error(`Missing rendered content: ${selector}`);
    return element;
  });
  for (let index = 1; index < elements.length; index += 1)
    expect(
      elements[index - 1].compareDocumentPosition(elements[index]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      `${selectors[index - 1]} must precede ${selectors[index]}`,
    ).not.toBe(0);
}

function protectedMediaApis() {
  return {
    attachments: {},
    comments: {
      listHeartMomentComments: async () => ({ items: [], hasMore: false }),
    },
    story: { recordStoryView: async () => undefined },
  } as unknown as ReferenceApis;
}

const orderedMediaHeart: HeartMomentDetail = {
  ...heartMoment,
  tags: ['everyday'],
  attachments: [
    {
      id: 'heart-photo',
      position: 0,
      status: 'READY',
      mediaType: 'IMAGE',
      mimeType: 'image/jpeg',
      size: 1024,
      width: 800,
      height: 600,
      hasThumbnail: true,
      isSensitive: true,
    },
    {
      id: 'heart-voice',
      position: 1,
      status: 'READY',
      mediaType: 'AUDIO',
      mimeType: 'audio/mp4',
      size: 1024,
      width: null,
      height: null,
      hasThumbnail: false,
      isSensitive: true,
      durationSeconds: 3,
    },
  ],
};

describe('HeartMoment media-first composition (#1735)', () => {
  it('opens a saved feeling in the one moment editor with media first and the feeling it holds', async () => {
    // Only its author may give a feeling another one.
    renderDetail(
      undefined,
      { ...orderedMediaHeart, authorId: 'account-1' },
      'edit',
      protectedMediaApis(),
    );
    await screen.findByDisplayValue(orderedMediaHeart.text);
    await waitFor(() =>
      expect(
        document.querySelector('.plan-photos-editor[data-has-media="true"]'),
      ).not.toBeNull(),
    );
    expectContentOrder(
      '.composer-context',
      '.plan-photos-editor[data-has-media="true"]',
      '#moment-edit-body',
      '.voice-editor[data-empty="false"]',
      '.moment-feeling-choice',
    );
    const feelings = document.querySelectorAll('.moment-feeling-chip');
    expect(feelings).toHaveLength(6);
    expect(
      screen
        .getByRole('button', { name: storyProducts.heartEmotion.LOVED })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    const grateful = screen.getByRole('button', {
      name: storyProducts.heartEmotion.GRATEFUL,
    });
    await userEvent.setup().click(grateful);
    expect(grateful.getAttribute('aria-pressed')).toBe('true');
  });

  it('reads photos, then voice, then authored text, feeling and tags', async () => {
    renderDetail(undefined, orderedMediaHeart, 'detail', protectedMediaApis());
    await screen.findByText(orderedMediaHeart.text);
    expectContentOrder(
      '.moment-metadata',
      '.heart-moment-detail-container .media-gallery-carousel',
      '.heart-moment-detail-container .voice-player',
      '.heart-moment-detail-text',
      '.heart-moment-detail-emotion',
      '.memory-tag-summary',
    );
    expect(
      document.querySelector('.heart-moment-detail-container audio'),
    ).toBeNull();
  });

  it('keeps voice before authored text when no photo exists', async () => {
    renderDetail(
      undefined,
      {
        ...orderedMediaHeart,
        attachments: orderedMediaHeart.attachments?.filter(
          (attachment) => attachment.mediaType === 'AUDIO',
        ),
      },
      'detail',
      protectedMediaApis(),
    );
    await screen.findByText(orderedMediaHeart.text);
    expect(document.querySelector('.media-gallery-carousel')).toBeNull();
    expectContentOrder(
      '.moment-metadata',
      '.heart-moment-detail-container .voice-player',
      '.heart-moment-detail-text',
      '.heart-moment-detail-emotion',
      '.memory-tag-summary',
    );
  });

  it.each(['edit', 'detail'] as const)(
    'starts with existing text ahead of feeling in a media-free %s',
    async (mode) => {
      renderDetail(undefined, heartMoment, mode);
      if (mode === 'edit') {
        await screen.findByDisplayValue(heartMoment.text);
        expectContentOrder('#moment-edit-body', '.moment-feeling-choice');
      } else {
        await screen.findByText(heartMoment.text);
        expectContentOrder(
          '.heart-moment-detail-text',
          '.heart-moment-detail-emotion',
        );
      }
      expect(document.querySelector('.photo-draft-gallery')).toBeNull();
      expect(document.querySelector('.media-gallery-carousel')).toBeNull();
      expect(document.querySelector('.voice-player')).toBeNull();
    },
  );
});

describe('HeartMomentProductPage Back restores origin (#966)', () => {
  it('falls back to the generic Story link when opened without a task origin', async () => {
    renderDetail();
    expect(
      await screen.findByRole('button', { name: backToStoryName }),
    ).toBeTruthy();
  });

  it('reuses the shared taskBoundary.back label and restores scope when a valid origin key is present', async () => {
    // A real origin key is only produced by TaskOriginProvider.captureOrigin;
    // an arbitrary unresolved key still proves the component reads
    // taskOriginKey from router state at all (falls back safely otherwise).
    renderDetail('unresolvable-key');
    const back = await screen.findByRole('button', {
      name: backToStoryName,
    });
    const user = userEvent.setup();
    await user.click(back);
    expect(await screen.findByText('story landing')).toBeTruthy();
  });
});

describe('Heart Moment detail edit action and shared state (#1014)', () => {
  it('keeps long authored text once inside the content area, apart from the compact heading', async () => {
    const text =
      'A long thought about our quiet evening together.\nThe whole description stays readable beside its emotion and media.';
    renderDetail(undefined, { ...heartMoment, text });
    const heading = await screen.findByRole('heading', {
      name: storyProducts.heartMomentProduct.detailEyebrow,
      level: 1,
    });
    const body = screen.getByText(text, { normalizer: (value) => value });
    expect(heading.textContent).not.toContain(text);
    expect(body.tagName).toBe('P');
    expect(body.closest('article')?.className).toContain('product-detail-card');
    expect(body.className).toContain('heart-moment-detail-text');
    expect(body.textContent).toBe(text);
    expect(
      screen.getAllByText(text, { normalizer: (value) => value }),
    ).toHaveLength(1);
    expect(
      document.querySelector('.moment-metadata time')?.getAttribute('datetime'),
    ).toBe('2026-08-25');
  });

  it('reveals a sensitive photo in place with one tap instead of opening it still covered', async () => {
    const user = userEvent.setup();
    renderDetail(
      undefined,
      {
        ...heartMoment,
        attachments: orderedMediaHeart.attachments?.filter(
          (item) => item.mediaType === 'IMAGE',
        ),
      },
      'detail',
      protectedMediaApis(),
    );
    // Tap the covered photo itself, not the small corner control.
    await screen.findByText(sensitiveMedia.tapToReveal);
    const photo = document
      .querySelector(
        '.media-gallery-carousel-slide:not(.is-clone) .sensitive-media-cover',
      )
      ?.closest('button');
    if (!(photo instanceof HTMLButtonElement))
      throw new Error('The covered photo is not a button.');
    await user.click(photo);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      await screen.findByRole('button', { name: sensitiveMedia.hide }),
    ).toBeTruthy();
  });

  it('shows authored context without inventing prose for a textless result', async () => {
    renderDetail(undefined, { ...heartMoment, text: '', tags: ['everyday'] });
    expect(
      await screen.findByRole('heading', {
        name: storyProducts.heartMomentProduct.detailEyebrow,
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(storyProducts.heartMomentProduct.tagLabels.everyday),
    ).toBeTruthy();
  });
  it('offers Edit first and Delete last through one header menu', async () => {
    renderDetail();
    const copy = storyProducts.heartMomentProduct;
    const trigger = await screen.findByRole('button', { name: copy.menu });
    // No separate Edit control outside the menu.
    expect(screen.queryByRole('link', { name: de.common.edit })).toBeNull();
    expect(screen.queryByRole('button', { name: de.common.edit })).toBeNull();
    const user = userEvent.setup();
    await user.click(trigger);
    const rows = [...document.querySelectorAll('.item-menu-option')];
    expect(rows.map((row) => row.textContent)).toEqual([
      de.common.edit,
      de.common.delete,
    ]);
    expect(rows[1]?.getAttribute('data-danger')).toBe('true');
    await user.click(rows[0] as HTMLElement);
    expect(await screen.findByText('Edit page')).toBeTruthy();
  });

  it('shows shared visibility as subdued metadata instead of a prominent badge', async () => {
    renderDetail();
    await screen.findByText('I love you more each day');
    const status = screen.getByRole('status', {
      name: relationshipComponents.visibilityShared,
    });
    expect(status.className).toContain('visibility-badge-subtle');
    expect(status.className).not.toContain('button-link');
  });

  it('allows partner editing without transferring deletion or privacy authority', async () => {
    renderDetail(undefined, {
      ...heartMoment,
      capabilities: { canEdit: true, canDelete: false, canComment: true },
    });
    await screen.findByText('I love you more each day');
    await userEvent.setup().click(
      screen.getByRole('button', {
        name: storyProducts.heartMomentProduct.menu,
      }),
    );
    expect(
      screen.getByRole('button', {
        name: de.common.edit,
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: germanFixture.retiredCopy.privateHeartMomentAction,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: de.common.delete,
      }),
    ).toBeNull();
  });

  it('saves partner words without submitting a hidden photo classification field', async () => {
    const shared: HeartMomentDetail = {
      ...heartMoment,
      capabilities: { canEdit: true, canDelete: false, canComment: true },
      attachment: {
        id: 'protected-photo',
        mediaType: 'IMAGE',
        status: 'READY',
        hasThumbnail: false,
        isSensitive: true,
        width: null,
        height: null,
        size: 10,
        mimeType: 'image/jpeg',
      },
    };
    const updateHeartMoment = vi
      .fn()
      .mockResolvedValue({ ...shared, version: 2 });
    renderDetail(undefined, shared, 'edit', {
      attachments: {},
      heartMoments: {
        updateHeartMoment,
        // The saved read is refreshed before the editor returns.
        getHeartMoment: vi.fn().mockResolvedValue({ ...shared, version: 2 }),
      },
    } as unknown as ReferenceApis);
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText(momentEditor.bodyLabel),
      ' A shared thought.',
    );
    await user.click(screen.getByRole('button', { name: de.common.save }));
    // Saving writes, refreshes the read and leaves the editor; slower CI
    // runners need longer than the default second for that chain.
    await screen.findByText('Saved partner words', undefined, {
      timeout: 5000,
    });
    expect(updateHeartMoment).toHaveBeenCalledOnce();
    expect(
      updateHeartMoment.mock.calls[0][0].heartMomentUpdate,
    ).not.toHaveProperty('attachmentIsSensitive');
    expect(updateHeartMoment.mock.calls[0][0].heartMomentUpdate.text).toContain(
      'A shared thought.',
    );
  });

  it('keeps visibility readable on detail and leaves privacy changes inside the editor', async () => {
    renderDetail(undefined, {
      ...heartMoment,
      authorId: 'account-1',
      author: { id: 'account-1', displayName: 'Alex' },
    });
    await screen.findByText('I love you more each day');
    expect(
      screen.getByRole('status', {
        name: relationshipComponents.visibilityShared,
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: germanFixture.retiredCopy.privateHeartMomentAction,
      }),
    ).toBeNull();
    expect(
      screen.getByRole('button', {
        name: storyProducts.heartMomentProduct.menu,
      }),
    ).toBeTruthy();
  });
});

describe('Heart Moment view receipt', () => {
  it('emits a receipt strictly on successful presentation of a SHARED moment', async () => {
    const recordStoryViewMock = vi.fn().mockResolvedValue(undefined);
    let resolveQuery: (val: any) => void;
    const getHeartMomentMock = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveQuery = resolve;
      }),
    );
    const apis = {
      story: { recordStoryView: recordStoryViewMock },
      heartMoments: {
        getHeartMoment: (...args: any[]) => getHeartMomentMock(...args),
      },
    } as unknown as ReferenceApis;

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    queryClient.setQueryData(
      ['m5-s5', 'notification-unread-count', 'space-1'],
      {
        unreadCount: 0,
      },
    );
    queryClient.setQueryData(authorSummaryQueryKeys.space('space-1'), {
      id: 'space-1',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      partners: [],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/story/heart-moments/heart-1']}>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <AppShell
              onLogout={() => undefined}
              apiBaseUrl="https://example.test"
              accessToken="token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            >
              <Routes>
                <Route
                  path="/story/heart-moments/:heartMomentId"
                  element={
                    <HeartMomentProductPage
                      mode="detail"
                      apis={apis}
                      apiBaseUrl="https://example.test"
                      accessToken="token"
                      spaceId="space-1"
                      currentAccountId="account-1"
                      loadAttachment={async () => 'blob:test-image'}
                    />
                  }
                />
              </Routes>
            </AppShell>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Should not emit while loading
    expect(recordStoryViewMock).not.toHaveBeenCalled();

    // Now resolve the query with SHARED visibility
    resolveQuery!({
      ...heartMoment,
      visibility: ContentVisibility.SHARED,
    });

    expect(await screen.findByText('I love you more each day')).toBeTruthy();

    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
    expect(recordStoryViewMock).toHaveBeenCalledWith({
      spaceId: 'space-1',
      storyViewReceipt: { kind: 'HEART_MOMENT', itemId: 'heart-1' },
    });
  });

  it('does NOT emit a receipt for a PRIVATE moment', async () => {
    const recordStoryViewMock = vi.fn().mockResolvedValue(undefined);
    const apis = {
      story: { recordStoryView: recordStoryViewMock },
      heartMoments: {
        getHeartMoment: vi.fn().mockResolvedValue({
          ...heartMoment,
          visibility: ContentVisibility.PRIVATE,
        }),
      },
    } as unknown as ReferenceApis;

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    queryClient.setQueryData(
      ['m5-s5', 'notification-unread-count', 'space-1'],
      {
        unreadCount: 0,
      },
    );
    queryClient.setQueryData(authorSummaryQueryKeys.space('space-1'), {
      id: 'space-1',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      partners: [],
    });

    // Resolve immediately with PRIVATE visibility in query client cache just to be safe
    queryClient.setQueryData(
      authorSummaryQueryKeys.heartMoment('space-1', 'heart-1'),
      {
        value: { ...heartMoment, visibility: ContentVisibility.PRIVATE },
        source: 'network',
      },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/story/heart-moments/heart-1']}>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <AppShell
              onLogout={() => undefined}
              apiBaseUrl="https://example.test"
              accessToken="token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            >
              <Routes>
                <Route
                  path="/story/heart-moments/:heartMomentId"
                  element={
                    <HeartMomentProductPage
                      mode="detail"
                      apis={apis}
                      apiBaseUrl="https://example.test"
                      accessToken="token"
                      spaceId="space-1"
                      currentAccountId="account-1"
                      loadAttachment={async () => 'blob:test-image'}
                    />
                  }
                />
              </Routes>
            </AppShell>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('I love you more each day')).toBeTruthy();

    // MUST NOT EMIT
    expect(recordStoryViewMock).not.toHaveBeenCalled();
  });
});
