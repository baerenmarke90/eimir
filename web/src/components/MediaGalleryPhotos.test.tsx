// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MediaGallery } from './MediaGallery';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('custom previews load no originals until open, keep only neighbours, and revoke on close', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', { revokeObjectURL: revoke });
  const load = vi.fn(async (id: string) => `blob:${id}`);
  render(
    <MediaGallery
      items={Array.from({ length: 6 }, (_, i) => ({
        id: `${i}`,
        mediaType: 'IMAGE' as const,
        isSensitive: false,
      }))}
      loadMedia={load}
      renderPreviews={(open) => (
        <button type="button" onClick={() => open(2)}>
          Open photo
        </button>
      )}
    />,
  );
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Open photo'));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  expect(load.mock.calls.map(([id]) => id).sort()).toEqual(['1', '2', '3']);
  // Wait for adopted URLs, not only for the asynchronous loader invocations.
  const expectedUrls = ['blob:1', 'blob:2', 'blob:3'];
  await waitFor(() =>
    expect(
      Array.from(screen.getByRole('dialog').querySelectorAll('img'))
        .map((image) => image.getAttribute('src'))
        .sort(),
    ).toEqual(expectedUrls),
  );
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(revoke.mock.calls.map(([url]) => url).sort()).toEqual(expectedUrls),
  );
  vi.unstubAllGlobals();
});

it('revokes a late original response after dismissal without publishing it', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', { revokeObjectURL: revoke });
  let resolve!: (value: string) => void;
  const load = vi.fn(
    () =>
      new Promise<string>((done) => {
        resolve = done;
      }),
  );
  render(
    <MediaGallery
      items={[{ id: 'one', mediaType: 'IMAGE', isSensitive: false }]}
      loadMedia={load}
      renderPreviews={(open) => (
        <button type="button" onClick={() => open(0)}>
          Open photo
        </button>
      )}
    />,
  );
  fireEvent.click(screen.getByText('Open photo'));
  await waitFor(() => expect(load).toHaveBeenCalledOnce());
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await act(async () => {
    resolve('blob:late');
  });
  expect(revoke).toHaveBeenCalledWith('blob:late');
  expect(screen.queryByRole('dialog')).toBeNull();
  vi.unstubAllGlobals();
});

it('closes the viewer when the photo is flung down (Motion Contract 4.6)', async () => {
  vi.stubGlobal('URL', { revokeObjectURL: vi.fn() });
  render(
    <MediaGallery
      items={[
        { id: 'a', mediaType: 'IMAGE', isSensitive: false },
        { id: 'b', mediaType: 'IMAGE', isSensitive: false },
      ]}
      loadMedia={async (id: string) => `blob:${id}`}
      renderPreviews={(open) => (
        <button type="button" onClick={() => open(0)}>
          Open photo
        </button>
      )}
    />,
  );
  fireEvent.click(screen.getByText('Open photo'));
  const dialog = await screen.findByRole('dialog');
  const stage = dialog.querySelector('.media-lightbox-stage') as HTMLElement;
  const pointer = (type: string, t: number, y: number) => {
    const event = new Event(type, { bubbles: true }) as PointerEvent;
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      clientX: { value: 0 },
      clientY: { value: y },
      timeStamp: { value: t },
      button: { value: 0 },
    });
    return event;
  };
  act(() => {
    stage.dispatchEvent(pointer('pointerdown', 0, 0));
    stage.dispatchEvent(pointer('pointermove', 16, 20));
    stage.dispatchEvent(pointer('pointermove', 32, 50));
    stage.dispatchEvent(pointer('pointerup', 40, 70));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
