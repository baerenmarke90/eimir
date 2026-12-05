// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MemoryMapEntry } from '../api/generated/models/MemoryMapEntry';
import { PrimaryTabPreparedContext } from '../client/primaryTabPrepared';
import { ClientProblemError } from '../client/problemDetails';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import copy from '../i18n/locales/memoryMap';
import { MemoryMapMemories, MemoryMapPhotoStack } from './MemoryMapMemories';
import { MemoryMapPage } from './MemoryMapPage';
import type { MapViewport } from './PlaceMapCanvas';

vi.mock('./PlaceMapCanvas', () => ({
  default: ({
    onLocationSelect,
    locations,
    focus,
    initialViewport,
    onViewportChange,
    onComplete,
  }: {
    onLocationSelect: (id: string) => void;
    locations: { id: string }[];
    focus?: { latitude: number; longitude: number };
    initialViewport?: MapViewport;
    onViewportChange: (viewport: MapViewport) => void;
    onComplete?: () => void;
  }) => (
    <div
      data-testid="external-map"
      data-locations={locations.map((item) => item.id).join(',')}
      data-focus={focus ? `${focus.latitude}:${focus.longitude}` : ''}
      data-viewport={initialViewport ? JSON.stringify(initialViewport) : ''}
    >
      <button type="button" onClick={() => onLocationSelect('49:7')}>
        Map marker
      </button>
      <button
        type="button"
        onClick={() =>
          onViewportChange({ latitude: 51, longitude: 8, zoom: 10 })
        }
      >
        Pan map
      </button>
      <button type="button" onClick={() => onComplete?.()}>
        Complete map
      </button>
    </div>
  ),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
/** The accessible name of a place with its number of moments. */
function placeLabel(name: string, count: number) {
  const template =
    count === 1 ? copy.locationCount_one : copy.locationCount_other;
  return template.replace('{{name}}', name).replace('{{count}}', String(count));
}
const item = {
  kind: 'MEMORY' as const,
  momentId: 'm1',
  memoryId: 'm1',
  title: 'By the lake',
  happenedOn: new Date('2026-10-30'),
  placeId: 'p1',
  placeName: 'Lake',
  latitude: 49,
  longitude: 7,
};
function setup(
  listMemoryMap: ReturnType<typeof vi.fn>,
  loadMemoryImage?: (
    memoryId: string,
    attachmentId: string,
    signal?: AbortSignal,
  ) => Promise<string>,
  options?: {
    sessionViewport?: { current?: MapViewport };
    entry?: string;
    prepared?: () => void;
  },
) {
  return render(
    <PrimaryTabPreparedContext.Provider value={options?.prepared ?? null}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter
          initialEntries={options?.entry ? [options.entry] : undefined}
        >
          <MemoryMapPage
            apis={
              { places: { listMemoryMap } } as unknown as SharedPlanningApis
            }
            spaceId="s1"
            accountId="a1"
            loadMemoryImage={loadMemoryImage}
            sessionViewport={options?.sessionViewport}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </PrimaryTabPreparedContext.Provider>,
  );
}
describe('Pro memory map', () => {
  it.each([1, -1])(
    'reads only two cards to locate the centered memory (direction %i)',
    async (direction) => {
      const items = Array.from({ length: 100 }, (_, i) => ({
        ...item,
        momentId: String(i),
      }));
      const select = vi.fn();
      const view = render(
        <MemoryRouter>
          <MemoryMapMemories
            placeName="Lake"
            items={items}
            activeMemoryId="0"
            onSelect={select}
            onOpen={vi.fn()}
            onReset={vi.fn()}
            preview={() => null}
            formatDate={() => ''}
            reveal={false}
          />
        </MemoryRouter>,
      );
      const strip =
        view.container.querySelector<HTMLElement>('.memory-map-strip');
      if (!strip) throw new Error('Expected a scrollable memory strip');
      vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 320, 100),
      );
      const reads = vi.fn();
      Array.from(strip.children).forEach((card, i) => {
        vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => {
          reads();
          return new DOMRect(30 + (i - 73) * 272 * direction, 0, 260, 100);
        });
      });
      fireEvent.scroll(strip);
      await vi.waitFor(() => expect(select).toHaveBeenCalledWith('73'));
      expect(reads).toHaveBeenCalledTimes(2);
    },
  );

  it('keeps the last viewport on reopen and gives an explicit place priority', async () => {
    await import('./PlaceMapCanvas');
    const sessionViewport: { current?: MapViewport } = {};
    const list = vi.fn().mockResolvedValue({ items: [item], nextCursor: null });
    const first = setup(list, undefined, { sessionViewport });
    fireEvent.click(await screen.findByRole('button', { name: 'Pan map' }));
    expect(sessionViewport.current).toEqual({
      latitude: 51,
      longitude: 8,
      zoom: 10,
    });
    first.unmount();

    const second = setup(list, undefined, { sessionViewport });
    expect(
      (await screen.findByTestId('external-map')).getAttribute('data-viewport'),
    ).toBe(JSON.stringify(sessionViewport.current));
    second.unmount();

    setup(list, undefined, {
      sessionViewport,
      entry: '/story/map?place=49%3A7',
    });
    const map = await screen.findByTestId('external-map');
    expect(map.getAttribute('data-viewport')).toBe('');
    expect(map.getAttribute('data-focus')).toBe('49:7');
  });

  it('bounds stacks to three distinct sources, prefers photos and retains the selected text source', () => {
    const entries = Array.from({ length: 40 }, (_, index) => ({
      ...item,
      momentId: `source-${index}`,
      title: `Visit ${index}`,
      previewAttachmentId: index % 2 ? `photo-${index}` : undefined,
    }));
    const preview = vi.fn((entry: MemoryMapEntry) => (
      <span>{entry.title}</span>
    ));
    const view = render(
      <MemoryMapPhotoStack
        entries={entries}
        expanded={false}
        preview={preview}
      />,
    );
    expect(
      view.container.querySelectorAll('.memory-map-stack-photo'),
    ).toHaveLength(3);
    expect(view.container.querySelector('[data-slot="0"]')?.textContent).toBe(
      'Visit 1',
    );
    expect(preview).toHaveBeenCalledTimes(3);
    view.rerender(
      <MemoryMapPhotoStack
        entries={entries}
        expanded
        activeMemoryId="source-38"
        preview={preview}
      />,
    );
    expect(view.container.querySelector('[data-slot="0"]')?.textContent).toBe(
      'Visit 38',
    );
    expect(
      view.container.querySelectorAll('.memory-map-stack-photo'),
    ).toHaveLength(3);
    expect(preview).toHaveBeenCalledTimes(6);
  });
  it('focuses a selected place, hides other markers and resets through the standard filter', async () => {
    setup(
      vi.fn().mockResolvedValue({
        items: [
          item,
          {
            ...item,
            momentId: 'm2',
            placeName: 'Zoo',
            latitude: 53,
            longitude: 10,
          },
        ],
        nextCursor: null,
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: placeLabel('Lake', 1) }),
    );
    expect(
      (await screen.findByTestId('external-map')).getAttribute(
        'data-locations',
      ),
    ).toBe('49:7');
    expect(screen.getByTestId('external-map').getAttribute('data-focus')).toBe(
      '49:7',
    );
    fireEvent.click(screen.getByRole('button', { name: copy.filter }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Zoo' }));
    await screen.findByRole('heading', { name: 'Zoo' });
    expect(
      screen.getByTestId('external-map').getAttribute('data-locations'),
    ).toBe('53:10');
    fireEvent.click(screen.getByRole('button', { name: copy.filter }));
    fireEvent.click(await screen.findByRole('radio', { name: copy.allPlaces }));
    await screen.findByRole('button', { name: placeLabel('Lake', 1) });
    expect(
      screen.getByTestId('external-map').getAttribute('data-locations'),
    ).toBe('49:7,53:10');
    expect(screen.getByTestId('external-map').getAttribute('data-focus')).toBe(
      '',
    );
  });
  it('sorts place choices by name after loading another page and retains grouping', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        items: [{ ...item, placeName: 'Zoo' }],
        nextCursor: 'next',
      })
      .mockResolvedValueOnce({
        items: [
          { ...item, placeName: 'Äpfel', momentId: 'm2', latitude: 50 },
          { ...item, placeName: 'Zoo', momentId: 'm3' },
        ],
        nextCursor: null,
      });
    setup(list);
    fireEvent.click(await screen.findByRole('button', { name: copy.loadMore }));
    await screen.findByRole('button', { name: placeLabel('Äpfel', 1) });
    const choices = screen.getAllByRole('button', { name: / · \d / });
    expect(choices.map((button) => button.getAttribute('aria-label'))).toEqual([
      placeLabel('Äpfel', 1),
      placeLabel('Zoo', 2),
    ]);
  });
  it('browses a fullscreen location without closing the map, then retains its selected scope on close', async () => {
    setup(vi.fn().mockResolvedValue({ items: [item], nextCursor: null }));
    fireEvent.click(
      await screen.findByRole('button', { name: copy.fullscreen }),
    );
    const dialog = await screen.findByRole('dialog', { name: copy.title });
    expect(screen.getAllByTestId('external-map')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Map marker' }));
    expect(
      (await screen.findByRole('link', { name: /By the lake/ })).getAttribute(
        'href',
      ),
    ).toBe('/story/memories/m1');
    expect(screen.getByRole('dialog', { name: copy.title })).toBe(dialog);
    fireEvent.click(
      within(dialog).getByRole('button', { name: copy.closeFullscreen }),
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog', { name: copy.title })).toBeNull(),
    );
    expect(
      (await screen.findByRole('link', { name: /By the lake/ })).getAttribute(
        'href',
      ),
    ).toBe('/story/memories/m1');
    expect(screen.getByTestId('external-map').getAttribute('data-focus')).toBe(
      '49:7',
    );
  });
  it('opens the map immediately, groups co-located sources and opens canonical memories', async () => {
    setup(
      vi.fn().mockResolvedValue({
        items: [
          item,
          { ...item, placeId: 'p2' },
          { ...item, momentId: 'm2', title: 'Second visit' },
        ],
        nextCursor: null,
      }),
    );
    const place = await screen.findByRole('button', {
      name: placeLabel('Lake', 2),
    });
    expect(await screen.findByTestId('external-map')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karte laden' })).toBeNull();
    fireEvent.click(place);
    expect(
      screen.getByRole('link', { name: /By the lake/ }).getAttribute('href'),
    ).toBe('/story/memories/m1');
    expect(screen.getByRole('link', { name: /Second visit/ })).toBeTruthy();
    expect(
      screen.getAllByText('30.10.2026', { selector: 'time' }),
    ).toHaveLength(2);
  });
  it('counts every kind of moment at a place and opens each one by its kind', async () => {
    setup(
      vi.fn().mockResolvedValue({
        items: [
          item,
          {
            ...item,
            kind: 'HEART_MOMENT',
            momentId: 'h1',
            memoryId: 'h1',
            title: 'Swim at dawn',
          },
          {
            ...item,
            kind: 'MILESTONE',
            momentId: 's1',
            memoryId: 's1',
            title: 'Moved in',
          },
          {
            ...item,
            kind: 'HEART_MOMENT',
            momentId: 'h2',
            memoryId: 'h2',
            title: 'Own bench',
            placeId: null,
            placeName: 'Bench',
            latitude: 48,
          },
        ],
        nextCursor: null,
      }),
    );
    expect(
      await screen.findByRole('button', { name: placeLabel('Bench', 1) }),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole('button', { name: placeLabel('Lake', 3) }),
    );
    const href = (name: RegExp) =>
      screen.getByRole('link', { name }).getAttribute('href');
    expect(href(/By the lake/)).toBe('/story/memories/m1');
    expect(href(/Swim at dawn/)).toBe('/story/heart-moments/h1');
    expect(href(/Moved in/)).toBe('/story/milestones/s1');
    expect(
      screen.getByText(copy.memoryCount_other.replace('{{count}}', '3')),
    ).toBeTruthy();
  });
  it('keeps photo failures browseable with the shared preview fallback', async () => {
    const load = vi.fn().mockRejectedValue(new Error('Image unavailable'));
    const view = setup(
      vi.fn().mockResolvedValue({
        items: [
          {
            ...item,
            previewAttachmentId: 'photo',
            previewIsSensitive: false,
            previewHasThumbnail: true,
          },
        ],
        nextCursor: null,
      }),
      load,
    );
    await screen.findByRole('button', { name: placeLabel('Lake', 1) });
    await vi.waitFor(() =>
      expect(
        view.container.querySelector(
          '.memory-map-thumbnail .eimir-icon-erinnerungen',
        ),
      ).toBeTruthy(),
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(
      'm1',
      'photo',
      expect.any(AbortSignal),
      'thumbnail',
    );
    fireEvent.click(
      screen.getByRole('button', { name: placeLabel('Lake', 1) }),
    );
    expect(
      screen.getByRole('link', { name: /By the lake/ }).getAttribute('href'),
    ).toBe('/story/memories/m1');
  });
  it('requires the server capability without retaining a stale map', async () => {
    setup(
      vi
        .fn()
        .mockRejectedValue(
          new ClientProblemError(
            'permission',
            403,
            'PREMIUM_ENTITLEMENT_REQUIRED',
          ),
        ),
    );
    await screen.findByText(copy.proTitle);
    expect(screen.queryByTestId('external-map')).toBeNull();
  });
  it('lets a bounded next page fill a sparse first page without automatic unbounded loading', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({ items: [], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [item], nextCursor: null });
    setup(load);
    expect(screen.queryByTestId('external-map')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: copy.loadMore }));
    await screen.findByRole('button', { name: placeLabel('Lake', 1) });
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0].cursor).toBe('next');
  });
  it('tells a preparation it is done once the map is complete', async () => {
    const prepared = vi.fn();
    setup(
      vi.fn().mockResolvedValue({ items: [item], nextCursor: null }),
      undefined,
      {
        prepared,
      },
    );
    const complete = await screen.findByRole('button', {
      name: 'Complete map',
    });
    expect(prepared).not.toHaveBeenCalled();
    fireEvent.click(complete);
    expect(prepared).toHaveBeenCalledOnce();
  });
  it('tells a preparation it is done when there is no map to draw', async () => {
    const prepared = vi.fn();
    setup(
      vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      undefined,
      {
        prepared,
      },
    );
    await screen.findByText(copy.emptyTitle);
    expect(prepared).toHaveBeenCalled();
  });
  it('keeps an empty map provider-free', async () => {
    setup(vi.fn().mockResolvedValue({ items: [], nextCursor: null }));
    await screen.findByText(copy.emptyTitle);
    expect(screen.queryByTestId('external-map')).toBeNull();
  });
});
