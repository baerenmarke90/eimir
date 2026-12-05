// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlaceDetail } from '../api/generated/models/PlaceDetail';
import { ClientProblemError } from '../client/problemDetails';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { i18n } from '../i18n';
import { PlaceMergeSheet } from './PlaceMergeSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';

const t = (key: string, options: Record<string, unknown> = {}) =>
  i18n.t(`m5s3.place.${key}`, options);

const place = (id: string, values: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    version: 1,
    address: null,
    description: null,
    archived: false,
    momentCount: 0,
    ...values,
  }) as unknown as PlaceDetail;

function Harness({
  apis,
  place: mine,
  onMerged,
}: {
  apis: SharedPlanningApis;
  place: PlaceDetail;
  onMerged: (kept: PlaceDetail, goneId: string) => void;
}) {
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const focus = useRef<HTMLButtonElement>(null);
  return (
    <PlaceMergeSheet
      open
      apis={apis}
      spaceId="space-1"
      place={mine}
      restoreFocusRef={focus}
      sheetRef={sheet}
      onClose={() => undefined}
      onMerged={onMerged}
    />
  );
}

function setup(
  records: Record<string, PlaceDetail[]>,
  merge = vi.fn(async ({ placeId }: { placeId: string }) => place(placeId)),
) {
  const reads: Record<string, number> = {};
  const all = Object.values(records).map((versions) => versions[0]);
  const places = {
    listSimilarPlaces: vi.fn(async () => ({ items: [records.Twin[0]] })),
    getPlacesOverview: vi.fn(async () => ({
      items: all.map((item) => ({
        place: item,
        city: null,
        matchedMoment: null,
      })),
      grouped: false,
      total: all.length,
      cities: [],
      nextCursor: null,
      hasMore: false,
    })),
    getPlace: vi.fn(async ({ placeId }: { placeId: string }) => {
      const read = reads[placeId] ?? 0;
      reads[placeId] = read + 1;
      const versions = records[placeId];
      return versions[Math.min(read, versions.length - 1)];
    }),
    mergePlaces: merge,
  };
  const onMerged = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness
          apis={{ places } as unknown as SharedPlanningApis}
          place={records.Mine[0]}
          onMerged={onMerged}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...places, onMerged };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

const records = () => ({
  Mine: [place('Mine', { momentCount: 3, version: 4 })],
  Twin: [
    place('Twin', {
      momentCount: 1,
      version: 7,
      description: 'Note',
      address: 'Street 1',
    }),
  ],
  Third: [place('Third')],
});
const pick = async (name: string) =>
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(name) }),
  );
const confirm = () =>
  screen.getByRole('button', {
    name: t('mergeConfirm'),
  }) as HTMLButtonElement;

it('suggests likely duplicates first and never offers the place itself', async () => {
  setup(records());
  await screen.findByRole('heading', { name: t('mergeSimilar') });
  await screen.findByRole('button', { name: /Third/ });
  expect(screen.getAllByRole('button', { name: /Twin/ })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /^Mine/ })).toBeNull();
});

it('says what happens and sends both versions', async () => {
  const { mergePlaces, onMerged } = setup(records());
  await pick('Twin');
  await waitFor(() => expect(confirm().disabled).toBe(false));
  expect(screen.getByRole('alertdialog')).toBeTruthy();
  expect(
    screen.getByText(t('mergeMoves', { count: 1, keep: 'Mine', gone: 'Twin' })),
  ).toBeTruthy();
  expect(screen.getByText(t('mergeNotes'))).toBeTruthy();
  expect(screen.getByText(t('mergeAddress'))).toBeTruthy();
  expect(screen.getByText(t('mergeGone', { gone: 'Twin' }))).toBeTruthy();
  expect(mergePlaces).not.toHaveBeenCalled();
  fireEvent.click(confirm());
  await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
  expect(mergePlaces).toHaveBeenCalledExactlyOnceWith({
    spaceId: 'space-1',
    placeId: 'Mine',
    ifMatch: '4',
    placeMerge: { otherPlaceId: 'Twin', expectedOtherVersion: 7 },
  });
  expect(onMerged.mock.calls[0][1]).toBe('Twin');
});

it('lets the other place remain', async () => {
  const { mergePlaces, onMerged } = setup(records());
  await pick('Twin');
  fireEvent.click(await screen.findByRole('radio', { name: /Twin/ }));
  expect(
    screen.getByText(t('mergeMoves', { count: 3, keep: 'Twin', gone: 'Mine' })),
  ).toBeTruthy();
  expect(screen.queryByText(t('mergeNotes'))).toBeNull();
  fireEvent.click(confirm());
  await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
  expect(mergePlaces.mock.calls[0][0]).toMatchObject({
    placeId: 'Twin',
    ifMatch: '7',
    placeMerge: { otherPlaceId: 'Mine', expectedOtherVersion: 4 },
  });
});

it('after a conflict shows the current places and needs a new confirmation', async () => {
  const changed = records();
  changed.Twin.push(place('Twin', { momentCount: 9, version: 8 }));
  const merge = vi
    .fn()
    .mockRejectedValueOnce(new ClientProblemError('conflict', 409))
    .mockImplementation(async ({ placeId }) => place(placeId));
  const { onMerged } = setup(changed, merge);
  await pick('Twin');
  await waitFor(() => expect(confirm().disabled).toBe(false));
  fireEvent.click(confirm());
  expect((await screen.findByRole('alert')).textContent).toBe(
    t('mergeChanged'),
  );
  await screen.findByText(
    t('mergeMoves', { count: 9, keep: 'Mine', gone: 'Twin' }),
  );
  expect(onMerged).not.toHaveBeenCalled();
  expect(merge).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(confirm().disabled).toBe(false));
  fireEvent.click(confirm());
  await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
  expect(merge.mock.calls[1][0].placeMerge.expectedOtherVersion).toBe(8);
});

it('keeps the confirmation locked until both places are read', async () => {
  const pending = records();
  const { getPlace } = setup(pending);
  getPlace.mockReturnValue(new Promise(() => undefined));
  await pick('Twin');
  expect(confirm().disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: t('mergeOther') }));
  expect(await screen.findByRole('button', { name: /Third/ })).toBeTruthy();
});
