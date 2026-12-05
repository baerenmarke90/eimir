// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentDetail } from '../api/generated/models/HeartMomentDetail';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import type { MilestoneDetail } from '../api/generated/models/MilestoneDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ReferenceApis } from '../client/referenceFlow';
import { i18n } from '../i18n';
import de from '../i18n/locales/de';
import momentEditor from '../i18n/locales/momentEditor';
import storyProducts from '../i18n/locales/storyProducts';
import { type EditableMoment, MomentEditPage } from './MomentEditPage';

const { revoke } = vi.hoisted(() => ({ revoke: vi.fn() }));
vi.mock('../client/productReadCache', async (original) => ({
  ...(await original<object>()),
  deleteProductReadCacheEntry: revoke,
}));

const copy = storyProducts.heartMomentProduct;
const day = new Date('2026-08-01T00:00:00Z');
const base = {
  spaceId: 'space-1',
  tags: [],
  happenedOn: day,
  createdAt: day,
  updatedAt: day,
  version: 1,
  author: { id: 'account-1', displayName: 'Alex' },
  authorId: 'account-1',
  capabilities: { canEdit: true, canDelete: true, canComment: true },
};
const photo = {
  id: 'photo-1',
  position: 0,
  status: 'READY',
  mediaType: 'IMAGE',
  mimeType: 'image/jpeg',
  size: 100,
  width: 800,
  height: 600,
  hasThumbnail: false,
  isSensitive: false,
} as const;
const memory: MemoryDetail = {
  ...base,
  id: 'memory-1',
  title: 'Our evening',
  body: 'Quiet words',
  attachments: [photo],
};
const sharedHeart: HeartMomentDetail = {
  ...base,
  id: 'heart-1',
  text: 'Our shared beginning',
  emotion: HeartEmotion.LOVED,
  visibility: ContentVisibility.SHARED,
  attachment: null,
};
const privateHeart: HeartMomentDetail = {
  ...sharedHeart,
  visibility: ContentVisibility.PRIVATE,
  location: { name: 'Lakeside', latitude: 52.5, longitude: 13.4 },
};
const milestone: MilestoneDetail = {
  ...base,
  id: 'milestone-1',
  title: 'Moved in',
  body: 'Our first home',
  tags: ['home'],
  happenedUntil: new Date('2026-08-03T00:00:00Z'),
};

const PATHS = {
  memory: '/story/memories/memory-1',
  heartMoment: '/story/heart-moments/heart-1',
  milestone: '/story/milestones/milestone-1',
} as const;

function Detail() {
  const location = useLocation();
  return (
    <output data-testid="detail">{JSON.stringify(location.state ?? {})}</output>
  );
}

function setup(moment: EditableMoment) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  });
  const queryKey =
    moment.kind === 'memory'
      ? authorSummaryQueryKeys.memory('space-1', moment.value.id)
      : moment.kind === 'heartMoment'
        ? authorSummaryQueryKeys.heartMoment('space-1', moment.value.id)
        : authorSummaryQueryKeys.milestone('space-1', moment.value.id);
  client.setQueryData(queryKey, { value: moment.value, source: 'network' });
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  const saved = { ...moment.value, version: 2 };
  const apis = {
    attachments: {},
    memories: {
      updateMemory: vi.fn().mockResolvedValue(saved),
      replaceMemoryAttachments: vi
        .fn()
        .mockResolvedValue({ ...saved, version: 3, attachments: [] }),
    },
    heartMoments: {
      changeHeartMomentVisibility: vi.fn().mockResolvedValue(saved),
      updateHeartMoment: vi.fn().mockResolvedValue({ ...saved, version: 3 }),
    },
    milestones: { updateMilestone: vi.fn().mockResolvedValue(saved) },
  };
  const detailPath = PATHS[moment.kind];
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[
          { pathname: `${detailPath}/edit`, state: { taskOriginKey: 'k1' } },
        ]}
      >
        <Routes>
          <Route
            path={`${detailPath}/edit`}
            element={
              <MomentEditPage
                moment={moment}
                queryKey={queryKey}
                apis={apis as unknown as ReferenceApis}
                apiBaseUrl="https://example.test"
                accessToken="token"
                spaceId="space-1"
                accountId="account-1"
              />
            }
          />
          <Route path={detailPath} element={<Detail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  return {
    apis,
    client,
    user,
    save: async () =>
      user.click(await screen.findByRole('button', { name: de.common.save })),
    returned: async () =>
      JSON.parse((await screen.findByTestId('detail')).textContent ?? '{}'),
  };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  // Reduced motion lets a closing sheet finish at once.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)',
    addEventListener() {},
    removeEventListener() {},
  }));
  // Keep unrelated reads (places, plans, tags, people) off the network.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  revoke.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MomentEditPage: Memory', () => {
  it('saves the words without replacing unchanged media and returns with the saved mark', async () => {
    const h = setup({ kind: 'memory', value: memory });
    const body = await screen.findByLabelText(momentEditor.bodyLabel);
    await h.user.clear(body);
    await h.user.type(body, 'Warm words');
    await h.save();
    expect(await h.returned()).toEqual({
      taskOriginKey: 'k1',
      memorySaved: true,
    });
    expect(h.apis.memories.updateMemory).toHaveBeenCalledOnce();
    const request = h.apis.memories.updateMemory.mock.calls[0][0];
    expect(request).toMatchObject({
      spaceId: 'space-1',
      memoryId: 'memory-1',
      ifMatch: '1',
    });
    expect(request.memoryUpdate).toMatchObject({
      title: 'Our evening',
      body: 'Warm words',
    });
    expect(h.apis.memories.replaceMemoryAttachments).not.toHaveBeenCalled();
  });

  it('replaces the media after the words, on the new version, when a photo was removed', async () => {
    const h = setup({ kind: 'memory', value: memory });
    const tile = await waitFor(() => {
      const found =
        document.querySelector<HTMLButtonElement>('.photo-draft-tile');
      if (!found) throw new Error('Missing editable photo');
      return found;
    });
    await act(async () => fireEvent.click(tile));
    await h.user.click(
      await screen.findByRole('button', { name: i18n.t('memory.photoRemove') }),
    );
    await waitFor(() =>
      expect(document.querySelector('.photo-draft-tile')).toBeNull(),
    );
    await h.save();
    await h.returned();
    expect(h.apis.memories.updateMemory).toHaveBeenCalledOnce();
    expect(h.apis.memories.replaceMemoryAttachments).toHaveBeenCalledOnce();
    expect(
      h.apis.memories.updateMemory.mock.invocationCallOrder[0],
    ).toBeLessThan(
      h.apis.memories.replaceMemoryAttachments.mock.invocationCallOrder[0],
    );
    expect(
      h.apis.memories.replaceMemoryAttachments.mock.calls[0][0],
    ).toMatchObject({
      memoryId: 'memory-1',
      ifMatch: '2',
      memoryAttachmentSet: { attachments: [], selectedCoverAttachmentId: null },
    });
  });

  it('asks for content instead of saving an empty moment', async () => {
    const h = setup({
      kind: 'memory',
      value: { ...memory, attachments: [] },
    });
    await h.user.clear(
      await screen.findByLabelText(de.memory.titleLabelOptional),
    );
    await h.user.clear(screen.getByLabelText(momentEditor.bodyLabel));
    await h.save();
    expect((await screen.findByRole('alert')).textContent).toBe(
      i18n.t('composer.emptyContent'),
    );
    expect(h.apis.memories.updateMemory).not.toHaveBeenCalled();
  });

  it('asks before discarding changes when it is closed', async () => {
    const h = setup({ kind: 'memory', value: memory });
    await h.user.type(
      await screen.findByLabelText(momentEditor.bodyLabel),
      ' more',
    );
    await h.user.click(screen.getByRole('button', { name: de.common.close }));
    expect(
      await screen.findByText(i18n.t('taskBoundary.discardTitle')),
    ).toBeTruthy();
    expect(screen.queryByTestId('detail')).toBeNull();
    await h.user.click(
      screen.getByRole('button', {
        name: i18n.t('taskBoundary.discardConfirm'),
      }),
    );
    expect(await h.returned()).toEqual({ taskOriginKey: 'k1' });
    expect(h.apis.memories.updateMemory).not.toHaveBeenCalled();
  });

  it('closes without asking when nothing changed', async () => {
    const h = setup({ kind: 'memory', value: memory });
    await h.user.click(
      await screen.findByRole('button', { name: de.common.close }),
    );
    expect(await h.returned()).toEqual({ taskOriginKey: 'k1' });
  });
});

describe('MomentEditPage: Heart Moment', () => {
  it('keeps its kind: no milestone, and the held feeling cannot be removed', async () => {
    setup({ kind: 'heartMoment', value: sharedHeart });
    const loved = await screen.findByRole('button', {
      name: storyProducts.heartEmotion.LOVED,
    });
    expect(loved.getAttribute('aria-pressed')).toBe('true');
    await userEvent.setup().click(loved);
    expect(loved.getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.queryByRole('button', { name: momentEditor.milestone }),
    ).toBeNull();
  });

  it('saves another feeling', async () => {
    const h = setup({ kind: 'heartMoment', value: sharedHeart });
    await h.user.click(
      await screen.findByRole('button', {
        name: storyProducts.heartEmotion.GRATEFUL,
      }),
    );
    await h.save();
    expect(await h.returned()).toEqual({ taskOriginKey: 'k1', saved: true });
    expect(
      h.apis.heartMoments.changeHeartMomentVisibility,
    ).not.toHaveBeenCalled();
    const request = h.apis.heartMoments.updateHeartMoment.mock.calls[0][0];
    expect(request).toMatchObject({ heartMomentId: 'heart-1', ifMatch: '1' });
    expect(request.heartMomentUpdate).toMatchObject({
      emotion: HeartEmotion.GRATEFUL,
      text: 'Our shared beginning',
    });
  });

  it('asks before sharing a private feeling and keeps it private on Cancel', async () => {
    const h = setup({ kind: 'heartMoment', value: privateHeart });
    await h.user.click(
      await screen.findByRole('button', {
        name: `${copy.visibilityLabel}: ${copy.visibilityPrivate}`,
      }),
    );
    await h.user.click(
      screen.getByRole('radio', { name: copy.visibilityShared }),
    );
    const ask = await screen.findByRole('alertdialog');
    await h.user.click(
      screen.getByRole('button', { name: de.common.cancel, hidden: true }),
    );
    await waitFor(() => expect(ask.hasAttribute('open')).toBe(false));
    expect(
      screen.getByRole('button', {
        name: `${copy.visibilityLabel}: ${copy.visibilityPrivate}`,
      }),
    ).toBeTruthy();
    await h.save();
    await h.returned();
    expect(
      h.apis.heartMoments.changeHeartMomentVisibility,
    ).not.toHaveBeenCalled();
  });

  it('changes the audience first, revokes the read cache and writes on the new version', async () => {
    const h = setup({ kind: 'heartMoment', value: sharedHeart });
    await h.user.click(
      await screen.findByRole('button', {
        name: `${copy.visibilityLabel}: ${copy.visibilityShared}`,
      }),
    );
    await h.user.click(
      screen.getByRole('radio', { name: copy.visibilityPrivate }),
    );
    await h.save();
    await h.returned();
    const change = h.apis.heartMoments.changeHeartMomentVisibility;
    const update = h.apis.heartMoments.updateHeartMoment;
    expect(change).toHaveBeenCalledOnce();
    expect(change.mock.calls[0][0]).toMatchObject({
      heartMomentId: 'heart-1',
      ifMatch: '1',
      heartMomentVisibilityChange: { visibility: ContentVisibility.PRIVATE },
    });
    expect(revoke).toHaveBeenCalledWith(
      'account-1',
      'space-1',
      'heartMoment',
      'heart-1',
    );
    expect(update).toHaveBeenCalledOnce();
    expect(change.mock.invocationCallOrder[0]).toBeLessThan(
      update.mock.invocationCallOrder[0],
    );
    expect(revoke.mock.invocationCallOrder[0]).toBeLessThan(
      update.mock.invocationCallOrder[0],
    );
    expect(update.mock.calls[0][0].ifMatch).toBe('2');
  });

  it('never sends shared Places or people for a private feeling, nor an unchanged place', async () => {
    const h = setup({ kind: 'heartMoment', value: privateHeart });
    await h.save();
    await h.returned();
    const update =
      h.apis.heartMoments.updateHeartMoment.mock.calls[0][0].heartMomentUpdate;
    for (const field of [
      'placeIds',
      'expectedPlaceIds',
      'personIds',
      'newPeople',
      'expectedPersonIds',
      'locations',
    ])
      expect(update).not.toHaveProperty(field);
  });

  it('admits one save for repeated submissions', async () => {
    const h = setup({ kind: 'heartMoment', value: sharedHeart });
    h.apis.heartMoments.updateHeartMoment.mockReturnValue(
      new Promise(() => {}),
    );
    const save = await screen.findByRole('button', { name: de.common.save });
    act(() => {
      save.click();
      save.click();
    });
    await waitFor(() =>
      expect(h.apis.heartMoments.updateHeartMoment).toHaveBeenCalled(),
    );
    await act(async () => fireEvent.submit(save.closest('form') ?? save));
    expect(h.apis.heartMoments.updateHeartMoment).toHaveBeenCalledOnce();
  });
});

describe('MomentEditPage: Milestone', () => {
  it('saves title, words, tags, period and media', async () => {
    const h = setup({ kind: 'milestone', value: milestone });
    const title = await screen.findByLabelText(de.memory.titleLabelOptional);
    await h.user.clear(title);
    await h.user.type(title, 'Moved in together');
    await h.user.type(screen.getByLabelText(momentEditor.bodyLabel), '!');
    await h.save();
    expect(await h.returned()).toEqual({ taskOriginKey: 'k1', saved: true });
    const request = h.apis.milestones.updateMilestone.mock.calls[0][0];
    expect(request).toMatchObject({ milestoneId: 'milestone-1', ifMatch: '1' });
    expect(request.milestoneUpdate).toMatchObject({
      title: 'Moved in together',
      body: 'Our first home!',
      tags: ['home'],
      happenedOn: day,
      happenedUntil: new Date('2026-08-03T00:00:00Z'),
      attachments: [],
      selectedCoverAttachmentId: null,
    });
  });
});
