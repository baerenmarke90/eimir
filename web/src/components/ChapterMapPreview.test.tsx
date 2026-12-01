// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  rememberConnectionChoice,
  resetChapterMapMemory,
} from '../client/chapterMap';
import type { MemoryMapSession } from '../client/memoryMapSession';
import { ClientProblemError } from '../client/problemDetails';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { ChapterMapPreview } from './ChapterMapPreview';

const canvas = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
}));
vi.mock('./PlaceMapCanvas', () => ({
  default: (props: Record<string, unknown>) => {
    canvas.props = props;
    return <div data-testid="external-map" />;
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  resetChapterMapMemory();
  canvas.props = null;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(350);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(280);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function entry(
  index: number,
  latitude: number,
  extra: Partial<ChapterMapEntry> = {},
): ChapterMapEntry {
  return {
    kind: 'MEMORY',
    momentId: `m${index}`,
    title: `Moment ${index}`,
    happenedOn: new Date(Date.UTC(2025, 6, index)),
    happenedUntil: null,
    placeId: `p${index}`,
    placeName: `Place ${index}`,
    latitude,
    longitude: 8 + latitude / 100,
    photo: null,
    ...extra,
  };
}

function show(
  listChapterMap: ReturnType<typeof vi.fn>,
  mapSession?: MemoryMapSession,
  client = new QueryClient(),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ChapterMapPreview
          apis={{ places: { listChapterMap } } as unknown as SharedPlanningApis}
          spaceId="space"
          accountId="lea"
          chapterId="chapter-1"
          mapSession={mapSession}
          mediaApis={null}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const page = (...items: ChapterMapEntry[]) =>
  vi.fn().mockResolvedValue({ items, nextCursor: null });
const call = (name: 'onComplete' | 'onTileError') =>
  (canvas.props as Record<string, () => void>)[name]();
const pins = () => document.querySelectorAll('.chapter-map-pin');

it('draws pins and connections and links to the large map of this chapter', async () => {
  show(page(entry(1, 54), entry(2, 54.1), entry(3, 54.1), entry(4, 54.2)));
  const link = await screen.findByRole('link');
  expect(link.getAttribute('href')).toBe('/story/map?chapter=chapter-1');
  expect(pins()).toHaveLength(3);
  expect(
    [...document.querySelectorAll('.chapter-map-pin-count')].map(
      (count) => count.textContent,
    ),
  ).toEqual(['2']);
  expect(document.querySelector('.chapter-arcs-dots')).not.toBeNull();
  expect(canvas.props).toBeNull();
});

it.each([
  ['no place', []],
  ['one place', [entry(1, 54), entry(2, 54)]],
])('shows nothing for %s', async (_name, items) => {
  const list = page(...items);
  const { container } = show(list);
  await waitFor(() => expect(list).toHaveBeenCalled());
  await Promise.resolve();
  expect(container.innerHTML).toBe('');
});

it.each([403, 404, 500])('shows nothing after a %s answer', async (status) => {
  const list = vi.fn().mockRejectedValue(
    new ClientProblemError({
      type: 'about:blank',
      title: 'x',
      detail: 'x',
      status,
      code: 'PREMIUM_ENTITLEMENT_REQUIRED',
    } as never),
  );
  const { container } = show(list);
  await waitFor(() => expect(list).toHaveBeenCalled());
  await Promise.resolve();
  expect(container.innerHTML).toBe('');
  expect(list).toHaveBeenCalledTimes(1);
});

it('reads every page of the projection, but never loops', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [entry(1, 54)], nextCursor: 'next' })
    .mockResolvedValueOnce({ items: [entry(2, 55)], nextCursor: null });
  show(list);
  await screen.findByRole('link');
  expect(list.mock.calls.map(([request]) => request.cursor)).toEqual([
    null,
    'next',
  ]);
  cleanup();
  const endless = vi
    .fn()
    .mockResolvedValue({ items: [entry(1, 54)], nextCursor: 'again' });
  show(endless);
  await waitFor(() => expect(endless).toHaveBeenCalledTimes(10));
  await Promise.resolve();
  expect(endless).toHaveBeenCalledTimes(10);
});

it('follows the rule and the remembered choice of connections', async () => {
  const everyday = [1, 2, 3, 4].map((index) => entry(index, 54 + (index % 2)));
  show(page(...everyday));
  await screen.findByRole('link');
  expect(pins()).toHaveLength(2);
  expect(document.querySelector('.chapter-arcs')).toBeNull();
  cleanup();
  rememberConnectionChoice('lea', 'chapter-1', true);
  show(page(...everyday));
  await screen.findByRole('link');
  expect(document.querySelector('.chapter-arcs-dots')).not.toBeNull();
});

it('draws itself once; a return finds it drawn', async () => {
  show(page(entry(1, 54), entry(2, 55)));
  await screen.findByRole('link');
  expect(document.querySelector('.chapter-arcs.is-entering')).not.toBeNull();
  cleanup();
  show(page(entry(1, 54), entry(2, 55)));
  await screen.findByRole('link');
  expect(document.querySelector('.chapter-arcs.is-entering')).toBeNull();
});

it('loads the real map only after the map was opened, as a still picture', async () => {
  show(page(entry(1, 54), entry(2, 55)), {});
  await screen.findByRole('link');
  expect(canvas.props).toBeNull();
  cleanup();
  show(page(entry(1, 54), entry(2, 55)), { opened: true });
  await screen.findByTestId('external-map');
  expect(canvas.props?.interactive).toBe(false);
  // The drawing stays until the map is complete and returns when it fails.
  expect(pins()).toHaveLength(2);
  call('onComplete');
  await waitFor(() => expect(pins()).toHaveLength(0));
  call('onTileError');
  await waitFor(() => expect(pins()).toHaveLength(2));
  expect(screen.queryByTestId('external-map')).toBeNull();
});

it('does not load the map while offline', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const client = new QueryClient();
  client.setQueryData(
    [
      ...authorSummaryQueryKeys.memoryMap('space'),
      'chapter',
      'chapter-1',
      'lea',
      undefined,
    ],
    [entry(1, 54), entry(2, 55)],
  );
  show(page(), { opened: true }, client);
  await waitFor(() => expect(pins()).toHaveLength(2));
  expect(screen.queryByTestId('external-map')).toBeNull();
});
