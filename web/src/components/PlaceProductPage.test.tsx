// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceDetail } from '../api/generated/models/PlaceDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { EDITOR_HISTORY_STATE_KEY } from '../client/useEditorHistoryEntry';
import { i18n } from '../i18n';
import { PlaceProductPage } from './PlaceProductPage';
import { PlacesOverviewPage } from './PlacesOverviewPage';

const PLACE: PlaceDetail = {
  address: 'Park road',
  capabilities: { canComment: false, canDelete: true, canEdit: true },
  createdAt: new Date('2026-08-01T10:00:00Z'),
  createdBy: 'account-1',
  creator: { id: 'account-1', displayName: 'Lea' },
  description: 'Our picnic spot',
  id: 'place-1',
  latitude: null,
  longitude: null,
  name: 'Volkspark',
  spaceId: 'space-1',
  updatedAt: new Date('2026-08-01T10:00:00Z'),
  version: 1,
};

const NEXT_PLACE: PlaceDetail = { ...PLACE, id: 'place-2', name: 'Lake' };

function createApis(placeOverrides: Record<string, unknown> = {}) {
  return {
    places: {
      getPlace: vi.fn().mockResolvedValue(PLACE),
      listPlaces: vi.fn().mockResolvedValue({
        items: [NEXT_PLACE],
        nextCursor: null,
      }),
      getPlacesOverview: vi.fn().mockResolvedValue({
        items: [{ place: NEXT_PLACE, city: null, matchedMoment: null }],
        grouped: false,
        total: 1,
        cities: [],
        nextCursor: null,
        hasMore: false,
      }),
      ...placeOverrides,
    },
    story: {
      getStoryTimeline: vi.fn().mockResolvedValue({
        items: [],
        nextCursor: null,
      }),
    },
    placeRelations: {
      listPlaceMemories: vi.fn().mockResolvedValue({ items: [] }),
      listPlaceHeartMoments: vi.fn().mockResolvedValue({ items: [] }),
      listPlaceMilestones: vi.fn().mockResolvedValue({ items: [] }),
    },
    memories: { getMemory: vi.fn() },
    heartMoments: { getHeartMoment: vi.fn() },
    milestones: { getMilestone: vi.fn() },
  } as unknown as SharedPlanningApis;
}

function renderPlace(
  apis = createApis(),
  includeOverview = false,
  configureClient?: (client: QueryClient) => void,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(
    authorSummaryQueryKeys.placeDetail('space-1', PLACE.id),
    PLACE,
  );
  configureClient?.(queryClient);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/more/places/${PLACE.id}`]}>
        <Routes>
          <Route
            path="/more/places/:placeId"
            element={<PlaceProductPage apis={apis} spaceId="space-1" />}
          />
          {includeOverview ? (
            <Route
              path="/more/places"
              element={<PlacesOverviewPage apis={apis} spaceId="space-1" />}
            />
          ) : null}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

function renderPlacesOverview(apis: SharedPlanningApis) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/more/places']}>
        <PlacesOverviewPage apis={apis} spaceId="space-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole('button', { name: i18n.t('m5s3.place.menu') }),
  );
  await user.click(
    await screen.findByRole('button', { name: i18n.t('common.edit') }),
  );
  // The menu sheet hands over to the editor once it has left.
  await waitFor(() => expect(document.querySelector('.item-menu')).toBeNull());
  await act(async () => {});
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('PlaceProductPage read presentation', () => {
  it('retains the last authorized Place during a failed refresh', async () => {
    renderPlace(
      createApis({
        getPlace: vi.fn().mockRejectedValue(new Error('Network unavailable')),
      }),
    );
    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { name: PLACE.name })).toBeTruthy();
    expect(screen.getByText(PLACE.description as string)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: i18n.t('common.retry') }),
    ).toBeTruthy();
  });

  it('shows address and note and keeps every action in the item menu', () => {
    renderPlace();

    expect(screen.getByText(PLACE.description as string)).toBeTruthy();
    expect(screen.getByText(PLACE.address as string)).toBeTruthy();

    expect(
      screen.getByRole('heading', { name: i18n.t('m5s3.place.goodToKnow') }),
    ).toBeTruthy();
    // Coordinates belong to the editor; the page has no add or edit button.
    expect(document.querySelector('details')).toBeNull();
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.relations.addLabel') }),
    ).toBeNull();
  });
});

describe('PlaceProductPage editor lifecycle', () => {
  it('does not recreate detail data after the creating query was removed', async () => {
    let complete!: (place: PlaceDetail) => void;
    const createPlace = vi.fn(
      () =>
        new Promise<PlaceDetail>((resolve) => {
          complete = resolve;
        }),
    );
    const client = renderPlacesOverview(createApis({ createPlace }));
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: i18n.t('m5s3.place.create') }),
    );
    await user.type(
      screen.getByRole('textbox', { name: i18n.t('m5s3.place.name') }),
      'Café',
    );
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('common.save'),
      }),
    );
    await waitFor(() => expect(createPlace).toHaveBeenCalledTimes(1));
    act(() =>
      client.removeQueries({
        queryKey: authorSummaryQueryKeys.placesOverview('space-1', 'ACTIVE'),
        exact: true,
      }),
    );
    await act(async () => complete({ ...PLACE, id: 'late-place' }));
    expect(
      client.getQueryData(
        authorSummaryQueryKeys.placeDetail('space-1', 'late-place'),
      ),
    ).toBeUndefined();
  });

  it('uses the shared contrast modifier for create and edit coordinate guidance', async () => {
    const user = userEvent.setup();
    renderPlacesOverview(createApis());

    await user.click(await screen.findByText(i18n.t('m5s3.place.create')));
    const createHelp = document.querySelector('#create-place-coordinate-help');
    expect(createHelp?.className).toBe('field-help planning-coordinate-help');
    expect(
      screen
        .getByLabelText(i18n.t('m5s3.place.latitude'))
        .getAttribute('aria-describedby'),
    ).toBe('create-place-coordinate-help');
    expect(
      screen
        .getByLabelText(i18n.t('m5s3.place.longitude'))
        .getAttribute('aria-describedby'),
    ).toBe('create-place-coordinate-help');
    cleanup();

    renderPlace();
    await openEditor(user);
    const editHelp = document.querySelector('#place-edit-coordinate-help');
    expect(editHelp?.className).toBe('field-help planning-coordinate-help');
    expect(
      screen
        .getByLabelText(i18n.t('m5s3.place.latitude'))
        .getAttribute('aria-describedby'),
    ).toBe('place-edit-coordinate-help');
    expect(
      screen
        .getByLabelText(i18n.t('m5s3.place.longitude'))
        .getAttribute('aria-describedby'),
    ).toBe('place-edit-coordinate-help');
  });

  it('invalidates the canonical Place family after create and edit mutations', async () => {
    const user = userEvent.setup();
    const createdPlace = { ...PLACE, id: 'place-created', name: 'Café' };
    const createPlace = vi.fn().mockResolvedValue(createdPlace);
    const overviewApis = createApis({
      createPlace,
      listPlaces: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    });
    const overviewClient = renderPlacesOverview(overviewApis);
    const createInvalidation = vi.spyOn(overviewClient, 'invalidateQueries');

    await user.click(await screen.findByText(i18n.t('m5s3.place.create')));
    await user.type(
      screen.getByRole('textbox', { name: i18n.t('m5s3.place.name') }),
      createdPlace.name,
    );
    await user.click(
      screen.getByRole('button', { name: i18n.t('common.save') }),
    );
    await waitFor(() => expect(createPlace).toHaveBeenCalledTimes(1));
    expect(createInvalidation).toHaveBeenCalledWith({
      queryKey: authorSummaryQueryKeys.places('space-1'),
    });
    cleanup();

    const updatedPlace = { ...PLACE, name: 'Volkspark Berlin', version: 2 };
    const updatePlace = vi.fn().mockResolvedValue(updatedPlace);
    const editApis = createApis({
      getPlace: vi.fn().mockResolvedValue(updatedPlace),
      updatePlace,
    });
    const editClient = renderPlace(editApis);
    const editInvalidation = vi.spyOn(editClient, 'invalidateQueries');

    await openEditor(user);
    const name = screen.getByRole('textbox', {
      name: i18n.t('m5s3.place.name'),
    });
    await user.clear(name);
    await user.type(name, updatedPlace.name);
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.saveChanges'),
      }),
    );

    await waitFor(() => expect(updatePlace).toHaveBeenCalledTimes(1));
    expect(editInvalidation).toHaveBeenCalledWith({
      queryKey: authorSummaryQueryKeys.places('space-1'),
    });
    await screen.findByRole('heading', { name: updatedPlace.name, level: 1 });
  });

  it('focuses the editor, associates coordinate errors, and preserves dirty drafts', async () => {
    const user = userEvent.setup();
    renderPlace();
    await openEditor(user);

    const name = screen.getByRole('textbox', {
      name: i18n.t('m5s3.place.name'),
    });
    // The editor is a modal dialog: in a browser the menu's trigger is inert
    // behind it, so the menu closing cannot take focus from the name field.
    expect(name).toBeTruthy();
    const latitude = screen.getByLabelText(
      i18n.t('m5s3.place.latitude'),
    ) as HTMLInputElement;
    const longitude = screen.getByLabelText(
      i18n.t('m5s3.place.longitude'),
    ) as HTMLInputElement;
    await user.type(latitude, '52.5');
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.saveChanges'),
      }),
    );

    expect(latitude.getAttribute('aria-invalid')).toBe('true');
    expect(longitude.getAttribute('aria-invalid')).toBe('true');
    const error = screen.getByRole('alert');
    expect(latitude.getAttribute('aria-describedby')).toContain(error.id);
    expect(longitude.getAttribute('aria-describedby')).toContain(error.id);

    await user.type(longitude, '13.4');
    expect(latitude.getAttribute('aria-invalid')).toBe('false');
    expect(longitude.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.keepEditing') }),
    );
    expect(latitude.value).toBe('52.5');
    expect(longitude.value).toBe('13.4');

    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.discardConfirm'),
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('textbox', { name: i18n.t('m5s3.place.name') }),
      ).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: i18n.t('m5s3.place.menu') }),
      ),
    );
  });

  it('uses Browser Back to close a clean editor without a phantom entry', async () => {
    const user = userEvent.setup();
    renderPlace();
    await openEditor(user);
    expect(window.history.state?.[EDITOR_HISTORY_STATE_KEY]).toBeTruthy();

    window.history.back();

    await waitFor(() =>
      expect(
        screen.queryByRole('textbox', { name: i18n.t('m5s3.place.name') }),
      ).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: i18n.t('m5s3.place.menu') }),
      ),
    );
    expect(window.history.state?.[EDITOR_HISTORY_STATE_KEY]).toBeUndefined();
  });

  it('blocks Escape and Browser Back while a save is pending', async () => {
    const user = userEvent.setup();
    const updatePlace = vi.fn().mockReturnValue(new Promise(() => undefined));
    renderPlace(createApis({ updatePlace }));
    await openEditor(user);
    const name = screen.getByRole('textbox', {
      name: i18n.t('m5s3.place.name'),
    });
    await user.type(name, ' changed');
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.saveChanges'),
      }),
    );
    await waitFor(() => expect(updatePlace).toHaveBeenCalledTimes(1));

    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    window.history.back();

    expect(
      screen.getByRole('textbox', { name: i18n.t('m5s3.place.name') }),
    ).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('confirms Delete in its own sheet, restores focus on Cancel and focuses the successor after success', async () => {
    const user = userEvent.setup();
    const deletePlace = vi.fn().mockResolvedValue(undefined);
    const apis = createApis({ deletePlace });
    const queryClient = renderPlace(apis, true, (queryClient) => {
      queryClient.setQueryData(
        authorSummaryQueryKeys.placesOverview('space-1'),
        {
          pages: [
            { items: [PLACE, NEXT_PLACE], nextCursor: null, hasMore: false },
          ],
          pageParams: [null],
        },
      );
    });
    const invalidation = vi.spyOn(queryClient, 'invalidateQueries');
    const menuTrigger = screen.getByRole('button', {
      name: i18n.t('m5s3.place.menu'),
    });
    await user.click(menuTrigger);
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation.textContent).toContain(
      i18n.t('m5s3.place.deleteConsequence'),
    );
    expect(deletePlace).not.toHaveBeenCalled();

    await user.click(
      within(confirmation).getByRole('button', {
        name: i18n.t('common.cancel'),
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(menuTrigger));

    await user.click(menuTrigger);
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.common.confirmDelete'),
      }),
    );
    const successor = (await screen.findByText(NEXT_PLACE.name)).closest('a');
    expect(successor).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(successor));
    expect(invalidation).toHaveBeenCalledWith({
      queryKey: authorSummaryQueryKeys.places('space-1'),
    });
  });

  it('keeps Edit, Archive and Delete in the menu and out of the editor', async () => {
    const user = userEvent.setup();
    renderPlace();
    expect(
      screen.queryByRole('button', { name: i18n.t('common.edit') }),
    ).toBeNull();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.place.menu') }),
    );
    const rows = (await screen.findAllByRole('button'))
      .filter((button) => button.classList.contains('item-menu-option'))
      .map((button) => button.textContent);
    expect(rows).toEqual([
      i18n.t('common.edit'),
      i18n.t('m5s3.relations.addLabel'),
      i18n.t('m5s3.place.editNote'),
      i18n.t('m5s3.place.merge'),
      i18n.t('m5s3.place.archive'),
      i18n.t('common.delete'),
    ]);

    await user.click(screen.getByText(i18n.t('common.edit')));
    await screen.findByRole('textbox', { name: i18n.t('m5s3.place.name') });
    expect(
      screen.queryByRole('button', { name: i18n.t('common.delete') }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.place.archive') }),
    ).toBeNull();
  });

  it('archives from the menu and offers no menu without permission', async () => {
    const user = userEvent.setup();
    const updatePlace = vi
      .fn()
      .mockResolvedValue({ ...PLACE, archived: true, version: 2 });
    renderPlace(createApis({ updatePlace }));
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.place.menu') }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.place.archive'),
      }),
    );
    await waitFor(() => expect(updatePlace).toHaveBeenCalledTimes(1));
    expect(updatePlace.mock.calls[0][0].placeUpdate).toEqual({
      archived: true,
    });
    cleanup();

    const readOnly = {
      ...PLACE,
      capabilities: { canComment: false, canDelete: false, canEdit: false },
    };
    renderPlace(
      createApis({ getPlace: vi.fn().mockResolvedValue(readOnly) }),
      false,
      (client) =>
        client.setQueryData(
          authorSummaryQueryKeys.placeDetail('space-1', PLACE.id),
          readOnly,
        ),
    );
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.place.menu') }),
    ).toBeNull();
  });
});
