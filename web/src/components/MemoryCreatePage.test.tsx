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
import type { ComponentProps } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MemoryPlanningRelationsApi } from '../api/generated/apis/MemoryPlanningRelationsApi';
import { PlacesApi } from '../api/generated/apis/PlacesApi';
import { PlansApi } from '../api/generated/apis/PlansApi';
import { WishesApi } from '../api/generated/apis/WishesApi';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import type { PlaceDetail } from '../api/generated/models/PlaceDetail';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  MEMORY_CREATE_RESULT_DELETED,
  RECONCILIATION_WINDOW_MS,
} from '../client/memoryCreateIdentity';
import { TaskOriginProvider } from '../client/taskOrigin';
import { i18n } from '../i18n';
import contextTags from '../i18n/locales/contextTags';
import de from '../i18n/locales/de';
import taskBoundary from '../i18n/locales/taskBoundary';
import { MemoryCreatePage } from './MemoryCreatePage';

const fixture = vi.hoisted(() => ({
  create: vi.fn(),
  createHeartMoment: vi.fn(),
  createMilestone: vi.fn(),
  people: [] as { id: string; displayName: string }[],
  get: vi.fn(),
  replace: vi.fn(),
  clear: vi.fn(),
  readyIds: [] as string[],
}));
vi.mock('../client/referenceFlow', async (original) => ({
  ...(await original<typeof import('../client/referenceFlow')>()),
  createReferenceApis: () => ({
    memories: {
      createMemory: fixture.create,
      getMemory: fixture.get,
      replaceMemoryAttachments: fixture.replace,
    },
    heartMoments: { createHeartMoment: fixture.createHeartMoment },
    milestones: { createMilestone: fixture.createMilestone },
  }),
}));
vi.mock('../client/peopleApi', () => ({
  createPeopleApi: () => ({
    listRelatedPersonsApiV1SpacesSpaceIdRelatedPersonsGet: async () =>
      fixture.people,
  }),
}));
vi.mock('../client/useAttachmentDrafts', () => ({
  useAttachmentDrafts: () => ({
    items: fixture.readyIds.map((id) => ({
      id,
      status: 'ready',
      file: new File(['x'], `${id}.jpg`, { type: 'image/jpeg' }),
      previewUrl: 'blob:preview',
    })),
    readyIds: fixture.readyIds,
    hasPending: false,
    clear: fixture.clear,
  }),
}));
// Isolate mutation/session ownership; real history/dialog behavior has separate browser evidence.
vi.mock('../client/useEditorHistoryEntry', () => ({
  useEditorHistoryEntry: ({ onClose }: { onClose: () => void }) => onClose,
}));
const confirmed = {
  id: 'saved-memory',
  title: 'Our evening',
  body: 'Quiet words',
  version: 1,
  attachments: [],
} as unknown as MemoryDetail;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function Harness({
  client,
  account = 'account-1',
  entryState,
  search = '',
  onSaved,
  experience,
}: {
  client: QueryClient;
  account?: string;
  entryState?: object;
  search?: string;
  onSaved: () => Promise<void>;
  experience?: Partial<ComponentProps<typeof MemoryCreatePage>>;
}) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[
          { pathname: '/story/memories/new', search, state: entryState },
        ]}
      >
        <TaskOriginProvider key={account} accountId={account} spaceId="space-1">
          <Routes>
            <Route
              path="/story/memories/new"
              element={
                <MemoryCreatePage
                  key={account}
                  accessToken="test-token"
                  apiBaseUrl="http://api.example.test"
                  spaceId="space-1"
                  accountId={account}
                  onSaved={onSaved}
                  {...experience}
                />
              }
            />
            <Route
              path="/story/memories/:id"
              element={<h1>Actual result destination</h1>}
            />
            <Route
              path="/story/heart-moments/:id"
              element={<h1>Saved feeling destination</h1>}
            />
            <Route
              path="/story/milestones/:id"
              element={<h1>Saved milestone destination</h1>}
            />
          </Routes>
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
function setup(onSaved = vi.fn().mockResolvedValue(undefined)) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    client,
    onSaved,
    ...render(<Harness client={client} onSaved={onSaved} />),
  };
}
const titleInput = () =>
  screen.getByLabelText(de.memory.titleLabelOptional) as HTMLInputElement;
function enterTitle(value = 'Our evening') {
  fireEvent.change(titleInput(), { target: { value } });
}
function submit() {
  const form = document.querySelector('form');
  if (!form) throw new Error('Memory form is missing');
  fireEvent.submit(form);
}
/** The day, places, people, tags, kind and links sit behind "Add more". */
function showMore() {
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('momentEditor.more') }),
  );
}
function showTags() {
  showMore();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('composer.tag') }));
}
const saveButton = () =>
  screen.getByRole('button', { name: i18n.t('common.save') });
const bodyInput = () =>
  screen.getByLabelText(
    i18n.t('momentEditor.bodyLabel'),
  ) as HTMLTextAreaElement;
beforeEach(() => {
  vi.clearAllMocks();
  fixture.readyIds = [];
  fixture.people = [];
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const verifyButton = () =>
  screen.getByRole('button', { name: taskBoundary.verify });
const requestOf = (call: number) => fixture.create.mock.calls[call]?.[0];

describe('Memory capture mutation ownership', () => {
  it('keeps empty Save operable for validation without sending a request', () => {
    setup();
    expect(titleInput().closest('details')).toBeNull();
    expect(titleInput().required).toBe(false);
    // The day stays folded away until "Add more" reveals it.
    expect(screen.queryByRole('button', { name: /^Datum:/ })).toBeNull();
    showMore();
    const dateTrigger = screen.getByRole('button', { name: /^Datum:/ });
    expect(dateTrigger.getAttribute('aria-haspopup')).toBe('dialog');
    const backing = titleInput().form?.elements.namedItem('happenedOn');
    expect(backing).toBeInstanceOf(HTMLInputElement);
    expect((backing as HTMLInputElement).type).toBe('date');
    const save = saveButton() as HTMLButtonElement;
    expect(save.form?.id).toBe('memory-create-form');
    expect(save.closest('form')).toBeNull();
    expect(save.disabled).toBe(false);
    submit();
    expect(fixture.create).not.toHaveBeenCalled();
    enterTitle();
    expect(save.disabled).toBe(false);
  });
  it('treats tags as optional context and replays the exact selected snapshot', async () => {
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockResolvedValueOnce(confirmed);
    setup();
    showTags();
    expect(screen.getByText(contextTags.suggestions)).toBeTruthy();
    const tag = screen.getByRole('checkbox', {
      name: de.memory.tagLabels.home,
    }) as HTMLInputElement;
    fireEvent.click(tag);
    expect(tag.checked).toBe(true);
    const customTag = screen.getByLabelText(contextTags.newLabel);
    fireEvent.change(customTag, { target: { value: 'Our tradition' } });
    fireEvent.keyDown(customTag, { key: 'Enter' });
    expect(saveButton().hasAttribute('disabled')).toBe(false);
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('common.done') }),
    );
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    expect(requestOf(0).memoryCreate.tags).toEqual(['home', 'Our tradition']);
    fireEvent.click(verifyButton());
    await screen.findByText('Actual result destination');
    expect(requestOf(1).memoryCreate).toBe(requestOf(0).memoryCreate);
  });
  it('protects a pending custom tag draft when leaving a clean capture', () => {
    setup();
    showTags();
    fireEvent.change(screen.getByLabelText(contextTags.newLabel), {
      target: { value: 'An unfinished label' },
    });
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    expect(fixture.create).not.toHaveBeenCalled();
  });
  it('locks duplicate submission and opens the confirmed result despite failed projection invalidation', async () => {
    const response = deferred<MemoryDetail>();
    fixture.create.mockReturnValue(response.promise);
    const onSaved = vi.fn().mockRejectedValue(new Error('Refresh unavailable'));
    const { client } = setup(onSaved);
    enterTitle();
    submit();
    submit();
    await waitFor(() => expect(fixture.create).toHaveBeenCalledTimes(1));
    expect(titleInput().closest('fieldset')?.disabled).toBe(true);
    expect(screen.getByText(taskBoundary.pending)).toBeTruthy();
    expect(screen.queryByText('Actual result destination')).toBeNull();
    await act(async () => response.resolve(confirmed));
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(
      client.getQueryData(
        authorSummaryQueryKeys.memory('space-1', confirmed.id),
      ),
    ).toEqual({ value: confirmed, source: 'network' });
    expect(fixture.clear).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
  it('retries a failed staged Plan association against the confirmed Memory without creating twice', async () => {
    vi.spyOn(PlansApi.prototype, 'listPlans').mockResolvedValue({
      items: [{ id: 'plan-staged', title: 'Our next outing' }],
    } as never);
    const link = vi
      .spyOn(MemoryPlanningRelationsApi.prototype, 'linkMemoryPlan')
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce(undefined);
    fixture.create.mockResolvedValue(confirmed);
    setup();
    enterTitle();
    showMore();
    fireEvent.click(
      screen.getByRole('button', {
        name: i18n.t('memoryProduct.planning.add'),
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Our next outing' }),
    );
    submit();
    const notice = await screen.findByText(i18n.t('composer.linkRecovery'));
    expect(fixture.create).toHaveBeenCalledTimes(1);
    expect(titleInput().closest('fieldset')?.disabled).toBe(true);
    fireEvent.click(
      within(notice.parentElement!).getByRole('button', {
        name: i18n.t('common.retry'),
      }),
    );
    await screen.findByText('Actual result destination');
    expect(fixture.create).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledTimes(2);
    expect(link.mock.calls.map(([request]) => request.memoryId)).toEqual([
      confirmed.id,
      confirmed.id,
    ]);
  });
  it('reports a local date error without locking or sending, then saves after correction', async () => {
    fixture.create.mockResolvedValue(confirmed);
    setup();
    enterTitle();
    showMore();
    fireEvent.click(screen.getByRole('button', { name: /^Datum:/ }));
    const date = screen.getByLabelText(de.memory.dateLabel, {
      selector: 'input',
    }) as HTMLInputElement;
    fireEvent.change(date, { target: { value: '10000-01-01' } });
    submit();
    expect(screen.getByText(taskBoundary.invalidDate)).toBeTruthy();
    expect(date.getAttribute('aria-invalid')).toBe('true');
    expect(date.disabled).toBe(false);
    expect(document.activeElement).toBe(date);
    expect(fixture.create).not.toHaveBeenCalled();
    expect(screen.queryByText(taskBoundary.uncertainTitle)).toBeNull();
    expect(screen.queryByText(taskBoundary.pending)).toBeNull();
    fireEvent.change(date, { target: { value: '2026-09-15' } });
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(1);
  });
  it('retains a definitively rejected draft and permits deliberate retry', async () => {
    fixture.create
      .mockRejectedValueOnce({ status: 422 })
      .mockResolvedValueOnce(confirmed);
    setup();
    enterTitle();
    submit();
    await waitFor(() =>
      expect(titleInput().closest('fieldset')?.disabled).toBe(false),
    );
    expect(titleInput().value).toBe('Our evening');
    expect(fixture.clear).not.toHaveBeenCalled();
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(2);
  });
  it('retains uncertain work without repeating POST after a lost response', async () => {
    fixture.create.mockRejectedValue(new Error('Response lost'));
    setup();
    enterTitle();
    submit();
    expect(await screen.findByText(taskBoundary.uncertainTitle)).toBeTruthy();
    expect(titleInput().value).toBe('Our evening');
    submit();
    expect(fixture.create).toHaveBeenCalledTimes(1);
    expect(fixture.clear).not.toHaveBeenCalled();
    expect(screen.getByText(taskBoundary.checkMoments)).toBeTruthy();
  });
  it('sends one request identity and keeps it out of the visible UI', async () => {
    fixture.create.mockResolvedValue(confirmed);
    setup();
    enterTitle();
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(requestOf(0).idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(document.body.textContent).not.toContain(
      requestOf(0).idempotencyKey,
    );
  });
  it('verifies an unknown outcome with the same identity and snapshot, then opens the one saved Memory', async () => {
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockResolvedValueOnce(confirmed);
    const { onSaved } = setup();
    enterTitle();
    submit();
    expect(await screen.findByText(taskBoundary.uncertainTitle)).toBeTruthy();
    // Nothing is replayed on its own: verification is an explicit action.
    expect(fixture.create).toHaveBeenCalledTimes(1);
    expect(fixture.clear).not.toHaveBeenCalled();

    fireEvent.click(verifyButton());
    expect(await screen.findByText('Actual result destination')).toBeTruthy();

    expect(fixture.create).toHaveBeenCalledTimes(2);
    expect(requestOf(1).idempotencyKey).toBe(requestOf(0).idempotencyKey);
    expect(requestOf(1).memoryCreate).toBe(requestOf(0).memoryCreate);
    expect(fixture.clear).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
  it('announces the check without claiming success or failure and keeps the input read-only', async () => {
    const response = deferred<MemoryDetail>();
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockReturnValueOnce(response.promise);
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());

    const status = await screen.findByRole('status');
    expect(status.textContent).toBe(taskBoundary.verifying);
    expect(titleInput().value).toBe('Our evening');
    expect(titleInput().closest('fieldset')?.disabled).toBe(true);
    expect(verifyButton().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(verifyButton());
    expect(fixture.create).toHaveBeenCalledTimes(2);
    await act(async () => response.resolve(confirmed));
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
  });
  it('stays honest when verification is itself unanswered and never replaces the input', async () => {
    fixture.create.mockRejectedValue(new Error('Response lost'));
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());
    expect(
      await screen.findByText(taskBoundary.verifyUnavailable),
    ).toBeTruthy();
    expect(screen.getByText(taskBoundary.uncertainTitle)).toBeTruthy();
    expect(titleInput().value).toBe('Our evening');
    expect(screen.queryByText('Actual result destination')).toBeNull();
    fireEvent.click(verifyButton());
    await waitFor(() => expect(fixture.create).toHaveBeenCalledTimes(3));
    expect(
      new Set(fixture.create.mock.calls.map(([r]) => r.idempotencyKey)).size,
    ).toBe(1);
  });
  it('does not send a verification request while offline', async () => {
    fixture.create.mockRejectedValue(new Error('Response lost'));
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    fireEvent.click(verifyButton());
    expect(
      await screen.findByText(taskBoundary.verifyUnavailable),
    ).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(1);
  });
  it('states honestly that an identity older than the reconciliation window cannot be verified', async () => {
    fixture.create.mockRejectedValue(new Error('Response lost'));
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    const later = Date.now() + RECONCILIATION_WINDOW_MS + 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent.click(verifyButton());

    expect(
      await screen.findByText(taskBoundary.unverifiableTitle),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: taskBoundary.verify }),
    ).toBeNull();
    expect(screen.getByText(taskBoundary.checkMoments)).toBeTruthy();
    expect(titleInput().value).toBe('Our evening');
    expect(fixture.create).toHaveBeenCalledTimes(1);
  });
  it('reports a confirmed-then-deleted Memory without recreating it and only then allows a fresh save', async () => {
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockRejectedValueOnce({
        status: 404,
        code: MEMORY_CREATE_RESULT_DELETED,
      })
      .mockResolvedValueOnce(confirmed);
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());

    expect(await screen.findByText(taskBoundary.deletedTitle)).toBeTruthy();
    expect(titleInput().value).toBe('Our evening');
    expect(titleInput().closest('fieldset')?.disabled).toBe(false);
    expect(fixture.create).toHaveBeenCalledTimes(2);

    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(3);
    expect(requestOf(2).idempotencyKey).not.toBe(requestOf(0).idempotencyKey);
  });
  it('uses a new identity for a deliberate retry after a definitive rejection', async () => {
    fixture.create
      .mockRejectedValueOnce({ status: 422 })
      .mockResolvedValueOnce(confirmed);
    setup();
    enterTitle();
    submit();
    await waitFor(() =>
      expect(titleInput().closest('fieldset')?.disabled).toBe(false),
    );
    enterTitle('Our evening, corrected');
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(requestOf(1).idempotencyKey).not.toBe(requestOf(0).idempotencyKey);
    expect(requestOf(1).memoryCreate.title).toBe('Our evening, corrected');
  });
  it('replays an atomic gallery create with the same identity and no separate bind request', async () => {
    fixture.readyIds = ['photo-1'];
    const bound = {
      ...confirmed,
      attachments: [{ id: 'photo-1', position: 0 }],
      version: 2,
    } as MemoryDetail;
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockResolvedValueOnce(bound);
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());
    await screen.findByText('Actual result destination');
    expect(requestOf(1).idempotencyKey).toBe(requestOf(0).idempotencyKey);
    expect(requestOf(1).memoryCreate).toBe(requestOf(0).memoryCreate);
    expect(requestOf(0).memoryCreate.attachments).toEqual([
      { attachmentId: 'photo-1', position: 0, isSensitive: false },
    ]);
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(fixture.create).toHaveBeenCalledTimes(2);
  });
  it('retains the draft after an atomic gallery failure and never claims a partial save', async () => {
    fixture.readyIds = ['photo-1'];
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockRejectedValueOnce({ status: 503 });
    setup();
    enterTitle();
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());
    await waitFor(() => expect(fixture.create).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(taskBoundary.partialTitle)).toBeNull();
    expect(screen.queryByText('Actual result destination')).toBeNull();
    expect(fixture.clear).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(titleInput().value).toBe('Our evening');
  });
  it('ignores a late verification result after replacement by another account task', async () => {
    const response = deferred<MemoryDetail>();
    fixture.create
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockReturnValueOnce(response.promise);
    const { client, onSaved, rerender } = setup();
    enterTitle('First account draft');
    submit();
    await screen.findByText(taskBoundary.uncertainTitle);
    fireEvent.click(verifyButton());
    rerender(<Harness client={client} account="account-2" onSaved={onSaved} />);
    enterTitle('Second account draft');
    await act(async () => response.resolve(confirmed));

    expect(titleInput().value).toBe('Second account draft');
    expect(screen.queryByText('Actual result destination')).toBeNull();
    expect(fixture.clear).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('does not send an offline write and permits deliberate retry after reconnecting', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    fixture.create.mockResolvedValue(confirmed);
    setup();
    enterTitle();
    submit();
    expect(screen.getByText(taskBoundary.offline)).toBeTruthy();
    expect(fixture.create).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(1);
  });
  it('ignores a late response after replacement by another account task', async () => {
    const response = deferred<MemoryDetail>();
    fixture.create.mockReturnValue(response.promise);
    const { client, onSaved, rerender } = setup();
    enterTitle('First account draft');
    submit();
    rerender(<Harness client={client} account="account-2" onSaved={onSaved} />);
    enterTitle('Second account draft');
    await act(async () => response.resolve(confirmed));
    expect(titleInput().value).toBe('Second account draft');
    expect(screen.queryByText('Actual result destination')).toBeNull();
    expect(
      client.getQueryData(
        authorSummaryQueryKeys.memory('space-1', confirmed.id),
      ),
    ).toBeUndefined();
    expect(fixture.clear).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('protects unload only when there is work to lose', () => {
    setup();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    enterTitle();
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe('Confirmed Plan handoff to Memory capture', () => {
  const entryState = {
    sourcePlan: {
      id: 'plan-1',
      spaceId: 'space-1',
      accountId: 'account-1',
      instance: 'http://api.example.test',
    },
  };
  const source = {
    id: 'plan-1',
    spaceId: 'space-1',
    title: 'A quiet evening',
    description: 'Bring our camera.',
    status: 'COMPLETED',
    experiencedOn: new Date('2026-10-18T00:00:00Z'),
    capabilities: { canEdit: true },
  } as PlanDetail;
  it('freshly reads the scoped completed Plan, seeds an editable draft and leaves creation deliberate', async () => {
    const get = vi
      .spyOn(PlansApi.prototype, 'getPlan')
      .mockResolvedValue(source);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const view = render(
      <Harness client={client} entryState={entryState} onSaved={vi.fn()} />,
    );
    await waitFor(() => expect(titleInput().value).toBe(source.title));
    expect(bodyInput().value).toBe(source.description);
    expect(fixture.create).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(1);
    view.unmount();
    get.mockClear();
    render(
      <Harness
        client={client}
        entryState={entryState}
        account="account-2"
        onSaved={vi.fn()}
      />,
    );
    expect(titleInput().value).toBe('');
    expect(get).not.toHaveBeenCalled();
  });
  it('never replaces words entered before a slow source read completes', async () => {
    const read = deferred<PlanDetail>();
    vi.spyOn(PlansApi.prototype, 'getPlan').mockImplementation(
      () => read.promise,
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <Harness client={client} entryState={entryState} onSaved={vi.fn()} />,
    );
    fireEvent.change(bodyInput(), {
      target: { value: 'My own words' },
    });
    await act(async () => read.resolve(source));
    expect(bodyInput().value).toBe('My own words');
    expect(titleInput().value).toBe('');
    expect(fixture.create).not.toHaveBeenCalled();
  });
  it('carries the canonical Place and never restores a deliberately removed selection', async () => {
    const place = {
      id: 'place-1',
      name: 'Bostalsee',
      address: 'Am See',
      latitude: 49.56,
      longitude: 7.07,
    } as PlaceDetail;
    vi.spyOn(PlansApi.prototype, 'getPlan').mockResolvedValue({
      ...source,
      placeId: place.id,
    });
    const read = vi
      .spyOn(PlacesApi.prototype, 'getPlace')
      .mockResolvedValue(place);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <Harness client={client} entryState={entryState} onSaved={vi.fn()} />,
    );
    await screen.findByText(place.name);
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('composer.place') }),
    );
    expect(screen.getByText(place.address!)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', {
        name: i18n.t('experiences.removePlace', { name: place.name }),
      }),
    );
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['plan-capture-place'] });
    });
    expect(read).toHaveBeenCalledTimes(2);
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('common.done') }),
    );
    await waitFor(() => expect(screen.queryByText(place.name)).toBeNull());
  });
  it('saves the source Place through the normal Memory create command', async () => {
    const place = {
      id: 'place-1',
      name: 'Bostalsee',
      address: 'Am See',
      latitude: 49.56,
      longitude: 7.07,
    } as PlaceDetail;
    vi.spyOn(PlansApi.prototype, 'getPlan').mockResolvedValue({
      ...source,
      placeId: place.id,
    });
    vi.spyOn(PlacesApi.prototype, 'getPlace').mockResolvedValue(place);
    fixture.create.mockResolvedValue(confirmed);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <Harness
        client={client}
        entryState={entryState}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    await screen.findByText(place.name);
    await waitFor(() =>
      expect(saveButton().hasAttribute('disabled')).toBe(false),
    );
    submit();
    await waitFor(() => expect(fixture.create).toHaveBeenCalled());
    expect(fixture.create.mock.calls[0][0].memoryCreate.placeIds).toEqual([
      place.id,
    ]);
  });
  it('sends the selected daily question key with a new guided experience', async () => {
    fixture.create.mockResolvedValueOnce(confirmed);
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    render(
      <Harness
        client={client}
        onSaved={vi.fn().mockResolvedValue(undefined)}
        experience={{
          experienceKind: 'HAPPINESS',
          experienceQuestion: 'What made today light?',
          experienceQuestionId: 'lightness',
          partnerName: 'B',
        }}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: /.+/u }), {
      target: { value: 'Our walk.' },
    });
    submit();
    await waitFor(() => expect(fixture.create).toHaveBeenCalledTimes(1));
    expect(requestOf(0).memoryCreate).toMatchObject({
      experienceKind: 'HAPPINESS',
      experienceQuestionId: 'lightness',
      title: 'What made today light?',
    });
  });

  describe('inside the card of another page', () => {
    function setupInline() {
      const inline = {
        closeRef: { current: null as ((go?: () => void) => void) | null },
        onClosed: vi.fn(),
        onResumed: vi.fn(),
        onShared: vi.fn(),
      };
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      render(
        <Harness
          client={client}
          onSaved={vi.fn().mockResolvedValue(undefined)}
          experience={{
            experienceKind: 'TIME_TRAVEL',
            experienceQuestion: 'What do you remember?',
            experienceQuestionId: 'oldSong',
            partnerName: 'Alex',
            inline,
          }}
        />,
      );
      return inline;
    }
    const words = () => screen.getByRole('textbox') as HTMLTextAreaElement;

    it('starts in the text, without header, date or place of its own', () => {
      setupInline();
      expect(document.activeElement).toBe(words());
      expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
      expect(document.querySelector('input[type="date"]')).toBeNull();
    });

    it('hands the shared entry back instead of opening it', async () => {
      fixture.create.mockResolvedValueOnce(confirmed);
      const inline = setupInline();
      fireEvent.change(words(), { target: { value: 'That summer.' } });
      fireEvent.click(
        screen.getByRole('button', {
          name: i18n.t('coupleExperiences.share', { name: 'Alex' }),
        }),
      );
      await waitFor(() => expect(inline.onShared).toHaveBeenCalledOnce());
      expect(inline.onShared.mock.calls[0][0].id).toBe('saved-memory');
      expect(requestOf(0).memoryCreate).toMatchObject({
        experienceKind: 'TIME_TRAVEL',
        experienceQuestionId: 'oldSong',
        title: 'What do you remember?',
      });
      expect(screen.queryByText('Actual result destination')).toBeNull();
    });

    it('closes at once without words and then goes where it was asked to', async () => {
      const inline = setupInline();
      const go = vi.fn();
      act(() => inline.closeRef.current?.(go));
      expect(inline.onClosed).toHaveBeenCalledOnce();
      await waitFor(() => expect(go).toHaveBeenCalledOnce());
    });

    it('asks before leaving written words and forgets the destination on staying', async () => {
      const inline = setupInline();
      const go = vi.fn();
      fireEvent.change(words(), { target: { value: 'That summer.' } });
      act(() => inline.closeRef.current?.(go));
      const sheet = await screen.findByRole('alertdialog');
      expect(inline.onClosed).not.toHaveBeenCalled();
      fireEvent.click(
        within(sheet).getByRole('button', {
          name: taskBoundary.keepEditing,
          hidden: true,
        }),
      );
      expect(words().value).toBe('That summer.');
      expect(go).not.toHaveBeenCalled();
    });
  });
});

describe('One moment editor kinds', () => {
  const savedFeeling = { id: 'heart-1', attachments: [] };
  const savedMilestone = { id: 'milestone-1', attachments: [] };
  const feelingChip = () =>
    screen.getByRole('button', { name: i18n.t('heartEmotion.LOVED') });
  const otherFeelingChip = () =>
    screen.getByRole('button', { name: i18n.t('heartEmotion.GRATEFUL') });
  const milestoneChip = () =>
    screen.getByRole('button', { name: i18n.t('momentEditor.milestone') });
  const pressed = (element: HTMLElement) =>
    element.getAttribute('aria-pressed') === 'true';
  const heartRequest = () => fixture.createHeartMoment.mock.calls[0]?.[0];
  function renderEditor(options: { search?: string; entryState?: object }) {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    return render(
      <Harness
        client={client}
        onSaved={vi.fn().mockResolvedValue(undefined)}
        {...options}
      />,
    );
  }
  async function choosePerson(name: string) {
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('people.with.tool') }),
    );
    const search = (await screen.findByRole('searchbox')) as HTMLInputElement;
    await screen.findByText(name);
    fireEvent.change(search, { target: { value: name } });
    fireEvent.keyDown(search, { key: 'Enter' });
  }
  function choosePrivate() {
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`^${i18n.t('heartMomentProduct.visibilityLabel')}:`),
      }),
    );
    fireEvent.click(
      screen.getByRole('radio', {
        name: i18n.t('heartMomentProduct.visibilityPrivate'),
        hidden: true,
      }),
    );
  }

  it('saves a chosen feeling as a shared Heart Moment with its places and people', async () => {
    const place = {
      id: 'place-1',
      name: 'Bostalsee',
      address: 'Am See',
      latitude: 49.56,
      longitude: 7.07,
    } as PlaceDetail;
    vi.spyOn(PlansApi.prototype, 'getPlan').mockResolvedValue({
      id: 'plan-1',
      spaceId: 'space-1',
      title: 'A quiet evening',
      description: 'Quiet words',
      status: 'COMPLETED',
      experiencedOn: new Date('2026-10-18T00:00:00Z'),
      capabilities: { canEdit: true },
      placeId: place.id,
    } as PlanDetail);
    vi.spyOn(PlacesApi.prototype, 'getPlace').mockResolvedValue(place);
    fixture.people = [{ id: 'person-1', displayName: 'Mia' }];
    fixture.createHeartMoment.mockResolvedValue(savedFeeling);
    renderEditor({
      entryState: {
        sourcePlan: {
          id: 'plan-1',
          spaceId: 'space-1',
          accountId: 'account-1',
          instance: 'http://api.example.test',
        },
      },
    });
    await screen.findByText(place.name);
    await waitFor(() => expect(titleInput().value).toBe('A quiet evening'));
    await choosePerson('Mia');
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('common.done') }),
    );
    fireEvent.click(feelingChip());
    expect(pressed(feelingChip())).toBe(true);
    await waitFor(() =>
      expect(saveButton().hasAttribute('disabled')).toBe(false),
    );
    submit();
    expect(await screen.findByText('Saved feeling destination')).toBeTruthy();
    expect(fixture.create).not.toHaveBeenCalled();
    expect(fixture.createMilestone).not.toHaveBeenCalled();
    expect(fixture.createHeartMoment).toHaveBeenCalledTimes(1);
    expect(heartRequest().spaceId).toBe('space-1');
    expect(heartRequest().idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(heartRequest().heartMomentCreate).toMatchObject({
      title: 'A quiet evening',
      text: 'Quiet words',
      emotion: 'LOVED',
      visibility: 'SHARED',
      placeIds: [place.id],
      personIds: ['person-1'],
      newPeople: [],
    });
  });

  it('saves a milestone and lets a feeling release it again', async () => {
    fixture.createMilestone.mockResolvedValue(savedMilestone);
    setup();
    enterTitle('We moved in');
    fireEvent.change(bodyInput(), { target: { value: 'Boxes everywhere' } });
    showMore();
    fireEvent.click(milestoneChip());
    expect(pressed(milestoneChip())).toBe(true);
    // A feeling and a milestone exclude each other.
    fireEvent.click(otherFeelingChip());
    expect(pressed(otherFeelingChip())).toBe(true);
    expect(pressed(milestoneChip())).toBe(false);
    fireEvent.click(milestoneChip());
    expect(pressed(milestoneChip())).toBe(true);
    expect(pressed(otherFeelingChip())).toBe(false);
    submit();
    expect(await screen.findByText('Saved milestone destination')).toBeTruthy();
    expect(fixture.create).not.toHaveBeenCalled();
    expect(fixture.createHeartMoment).not.toHaveBeenCalled();
    expect(fixture.createMilestone).toHaveBeenCalledTimes(1);
    expect(
      fixture.createMilestone.mock.calls[0][0].milestoneCreate,
    ).toMatchObject({
      title: 'We moved in',
      body: 'Boxes everywhere',
      placeIds: [],
    });
  });

  it('keeps a private feeling private and asks before leaving it', async () => {
    fixture.people = [{ id: 'person-1', displayName: 'Mia' }];
    fixture.createHeartMoment.mockResolvedValue(savedFeeling);
    setup();
    enterTitle('Only for me');
    showMore();
    await choosePerson('Mia');
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('common.done') }),
    );
    fireEvent.click(feelingChip());
    choosePrivate();
    // Nobody else and no shared plan or wish belong to a private feeling.
    expect(
      screen.queryByRole('button', { name: i18n.t('people.with.tool') }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: i18n.t('memoryProduct.planning.add'),
      }),
    ).toBeNull();

    fireEvent.click(milestoneChip());
    const sheet = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(sheet).getByRole('button', {
        name: i18n.t('common.cancel'),
        hidden: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(pressed(milestoneChip())).toBe(false);
    expect(pressed(feelingChip())).toBe(true);

    submit();
    expect(await screen.findByText('Saved feeling destination')).toBeTruthy();
    const create = heartRequest().heartMomentCreate;
    expect(create).toMatchObject({
      title: 'Only for me',
      emotion: 'LOVED',
      visibility: 'PRIVATE',
    });
    expect(create).not.toHaveProperty('personIds');
    expect(create).not.toHaveProperty('newPeople');
    expect(create).not.toHaveProperty('placeIds');
  });

  it.each([
    ['feeling', () => feelingChip()],
    ['milestone', () => milestoneChip()],
  ] as const)(
    'opens ?kind=%s unfolded with that kind chosen',
    (preset, chip) => {
      renderEditor({ search: `?kind=${preset}` });
      expect(
        screen.queryByRole('button', { name: i18n.t('momentEditor.more') }),
      ).toBeNull();
      expect(screen.getByRole('button', { name: /^Datum:/ })).toBeTruthy();
      expect(pressed(chip())).toBe(true);
    },
  );

  it('pre-links the wish a moment fulfils and links it after the save', async () => {
    const getWish = vi.spyOn(WishesApi.prototype, 'getWish');
    const completeWish = vi.spyOn(WishesApi.prototype, 'completeWish');
    const link = vi
      .spyOn(MemoryPlanningRelationsApi.prototype, 'linkMemoryWish')
      .mockResolvedValue(undefined);
    fixture.create.mockResolvedValue(confirmed);
    renderEditor({
      entryState: {
        sourceWish: {
          id: 'wish-1',
          title: 'See the sea',
          spaceId: 'space-1',
          accountId: 'account-1',
          instance: 'http://api.example.test',
        },
      },
    });
    expect(
      screen.queryByRole('button', { name: i18n.t('momentEditor.more') }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'See the sea' })).toBeTruthy();
    enterTitle();
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(fixture.create).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledTimes(1);
    expect(link.mock.calls[0][0]).toEqual({
      spaceId: 'space-1',
      memoryId: confirmed.id,
      targetId: 'wish-1',
    });
    // Without "We did it" the wish itself stays as it is.
    expect(getWish).not.toHaveBeenCalled();
    expect(completeWish).not.toHaveBeenCalled();
  });

  describe('"We did it" (completeOnSave)', () => {
    const fulfilling = {
      sourceWish: {
        id: 'wish-1',
        title: 'See the sea',
        spaceId: 'space-1',
        accountId: 'account-1',
        instance: 'http://api.example.test',
        completeOnSave: true,
      },
    };
    const serverWish = (status: 'OPEN' | 'COMPLETED' | 'PLANNED') =>
      ({ id: 'wish-1', spaceId: 'space-1', status, version: 3 }) as never;

    it('completes the wish with its fetched version only after the moment and its link are saved', async () => {
      const link = vi
        .spyOn(MemoryPlanningRelationsApi.prototype, 'linkMemoryWish')
        .mockResolvedValue(undefined);
      const fetchWish = vi
        .spyOn(WishesApi.prototype, 'getWish')
        .mockResolvedValue(serverWish('OPEN'));
      const complete = vi
        .spyOn(WishesApi.prototype, 'completeWish')
        .mockResolvedValue(serverWish('COMPLETED'));
      fixture.create.mockResolvedValue(confirmed);
      renderEditor({ entryState: fulfilling });
      expect(screen.getByRole('button', { name: 'See the sea' })).toBeTruthy();
      // Opening the editor changes nothing yet.
      expect(fetchWish).not.toHaveBeenCalled();
      expect(complete).not.toHaveBeenCalled();
      enterTitle();
      submit();
      expect(await screen.findByText('Actual result destination')).toBeTruthy();
      expect(fixture.create).toHaveBeenCalledTimes(1);
      expect(link).toHaveBeenCalledTimes(1);
      expect(complete).toHaveBeenCalledTimes(1);
      expect(complete.mock.calls[0][0]).toEqual({
        spaceId: 'space-1',
        wishId: 'wish-1',
        ifMatch: '3',
      });
      expect(fetchWish.mock.calls[0][0]).toEqual({
        spaceId: 'space-1',
        wishId: 'wish-1',
      });
      expect(link.mock.invocationCallOrder[0]).toBeLessThan(
        fetchWish.mock.invocationCallOrder[0],
      );
      expect(fetchWish.mock.invocationCallOrder[0]).toBeLessThan(
        complete.mock.invocationCallOrder[0],
      );
    });

    it.each(['COMPLETED', 'PLANNED'] as const)(
      'leaves a wish that is %s meanwhile as it is',
      async (status) => {
        vi.spyOn(
          MemoryPlanningRelationsApi.prototype,
          'linkMemoryWish',
        ).mockResolvedValue(undefined);
        vi.spyOn(WishesApi.prototype, 'getWish').mockResolvedValue(
          serverWish(status),
        );
        const complete = vi.spyOn(WishesApi.prototype, 'completeWish');
        fixture.create.mockResolvedValue(confirmed);
        renderEditor({ entryState: fulfilling });
        enterTitle();
        submit();
        expect(
          await screen.findByText('Actual result destination'),
        ).toBeTruthy();
        expect(complete).not.toHaveBeenCalled();
      },
    );

    it('keeps the saved moment when the completion fails and retries it without creating twice', async () => {
      const link = vi
        .spyOn(MemoryPlanningRelationsApi.prototype, 'linkMemoryWish')
        .mockResolvedValue(undefined);
      vi.spyOn(WishesApi.prototype, 'getWish').mockResolvedValue(
        serverWish('OPEN'),
      );
      const complete = vi
        .spyOn(WishesApi.prototype, 'completeWish')
        .mockRejectedValueOnce({ status: 503 })
        .mockResolvedValueOnce(serverWish('COMPLETED'));
      fixture.create.mockResolvedValue(confirmed);
      renderEditor({ entryState: fulfilling });
      enterTitle();
      submit();
      const notice = await screen.findByText(i18n.t('composer.linkRecovery'));
      expect(fixture.create).toHaveBeenCalledTimes(1);
      expect(complete).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Actual result destination')).toBeNull();
      fireEvent.click(
        within(notice.parentElement as HTMLElement).getByRole('button', {
          name: i18n.t('common.retry'),
        }),
      );
      expect(await screen.findByText('Actual result destination')).toBeTruthy();
      expect(fixture.create).toHaveBeenCalledTimes(1);
      expect(complete).toHaveBeenCalledTimes(2);
      expect(
        link.mock.calls.every(([request]) => request.memoryId === confirmed.id),
      ).toBe(true);
    });
  });

  it('sends an untitled moment with an empty title', async () => {
    fixture.create.mockResolvedValue(confirmed);
    setup();
    fireEvent.change(bodyInput(), { target: { value: 'Just words' } });
    submit();
    expect(await screen.findByText('Actual result destination')).toBeTruthy();
    expect(requestOf(0).memoryCreate).toMatchObject({
      title: '',
      body: 'Just words',
    });
  });
});
