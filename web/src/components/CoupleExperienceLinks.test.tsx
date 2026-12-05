// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecapsApi } from '../api/generated/apis/RecapsApi';
import { RecapViewFromJSON } from '../api/generated/models/RecapView';
import { ApiRuntimeProvider } from '../client/apiRuntimeContext';
import coupleExperiences from '../i18n/locales/coupleExperiences';
import recaps from '../i18n/locales/recaps';
import relationshipReflections from '../i18n/locales/relationshipReflections';
import { CoupleExperienceLinks } from './CoupleExperienceLinks';
import { RecapDiscoverLead } from './RecapDiscoverLead';
import type { RecapMediaProps } from './RecapMedia';

const presentation = vi.hoisted(() => ({
  proActive: false,
  incomplete: false,
}));
vi.mock('../client/proPresentation', () => ({
  useHideProFeatureMarks: () => presentation.proActive,
  useSessionSpaceEntitlement: () => ({
    query: {
      data: presentation.proActive
        ? presentation.incomplete
          ? {}
          : { capabilities: ['games.couple'] }
        : undefined,
    },
  }),
}));
vi.mock('../client/useMemberAvatarUrl', () => ({
  useMemberAvatarUrl: () => null,
}));
const reads = vi.hoisted(() => ({
  prompts: vi.fn(),
  space: vi.fn(),
}));
vi.mock('../api/generated/apis/GamesApi', () => ({
  GamesApi: class {
    getCoupleExperienceQuestions = reads.prompts;
  },
}));
vi.mock('../client/gameParticipants', () => ({
  loadGameParticipants: reads.space,
}));

const october = RecapViewFromJSON({
  id: 'october',
  kind: 'MONTH',
  year: 2026,
  month: 10,
  variant: 0,
  version: 1,
  startsOn: '2026-10-01',
  throughOn: '2026-10-31',
  isPartial: false,
  status: 'READY',
  theme: 'WORDS',
  generatedAt: '2026-11-01T06:00:00Z',
  savedAt: null,
  locale: 'de-DE',
  headline: null,
  introduction: null,
  sources: [
    {
      key: 'HEART_MOMENT:note',
      id: 'note',
      kind: 'HEART_MOMENT',
      title: 'Morning note',
      excerpt: null,
      available: true,
      occurredOn: '2026-10-26',
      version: 1,
      previewAttachmentId: null,
      previewIsSensitive: false,
    },
  ],
  reflections: [],
  ownDraft: null,
});

const media = {
  mediaApis: { attachments: { contentBaseUrl: 'https://media.test' } },
  account: { id: 'account-1' },
  spaceId: 'space-1',
} as unknown as RecapMediaProps;

const recapsApi = {
  getRecapOverview: vi.fn(async () => ({ editions: [october] })),
} as unknown as RecapsApi;

function renderDiscover(lead: ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/story']}>
        <Routes>
          <Route
            path="/story"
            element={<CoupleExperienceLinks onOpen={() => {}} lead={lead} />}
          />
          <Route path="/story/recaps/:id" element={<p>Recap reader</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const lead = (today: string) => (
  <RecapDiscoverLead
    api={recapsApi}
    today={new Date(today)}
    onOpen={() => {}}
    {...media}
  />
);

const prompts = (
  kind: string,
  states: { answeredByMe?: boolean; answeredByPartner?: boolean }[] = [],
) => {
  const ids =
    kind === 'HAPPINESS'
      ? ['warmWords', 'ordinaryJoy', 'laughter']
      : ['unexpected', 'oldSong', 'firstMeeting'];
  return {
    kind,
    localDate: new Date('2026-12-01'),
    questionIds: ids,
    questionStates: ids.map((questionId, index) => ({
      questionId,
      answeredByMe: false,
      answeredByPartner: false,
      ...states[index],
    })),
    refreshAfterSeconds: 3600,
  };
};

function renderEntry() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApiRuntimeProvider
        apiBaseUrl=""
        accessToken="test"
        accountId="a"
        spaceId="space"
      >
        <MemoryRouter initialEntries={['/story']}>
          <CoupleExperienceLinks onOpen={() => {}} />
        </MemoryRouter>
      </ApiRuntimeProvider>
    </QueryClientProvider>,
  );
}

const card = () => screen.getAllByRole('link')[0];
const row = () => screen.getAllByRole('link')[1];

beforeEach(() => {
  reads.prompts.mockReset();
  reads.prompts.mockImplementation(async ({ kind }) => prompts(kind));
  reads.space.mockReset();
  reads.space.mockResolvedValue([
    { id: 'a', displayName: 'Lea Own' },
    { id: 'b', displayName: 'Alex Two' },
  ]);
  localStorage.clear();
  presentation.proActive = false;
  presentation.incomplete = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T10:00:00Z'));
  window.matchMedia = vi.fn().mockReturnValue({ matches: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Discover couple experiences (#1907 F4)', () => {
  it('lists only the two guided experiences, each marked Pro for Free', () => {
    renderDiscover(null);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/story/happiness',
      '/story/time-travel',
    ]);
    expect(
      screen.queryByText(relationshipReflections.passport.title),
    ).toBeNull();
    for (const link of links)
      expect(link.textContent).toContain(coupleExperiences.pro);
  });

  it('ends each row in a chevron instead of a Pro mark with Pro', () => {
    presentation.proActive = true;
    renderDiscover(null);
    for (const link of screen.getAllByRole('link')) {
      expect(link.textContent).not.toContain(coupleExperiences.pro);
      expect(link.querySelector('.couple-experience-chevron')).not.toBeNull();
    }
  });

  it('leads with a new recap until it is opened, then stays calm', async () => {
    renderDiscover(lead('2026-11-02'));
    const card = await screen.findByRole('link', {
      name: new RegExp(recaps.discoverNew),
    });
    expect(card.getAttribute('href')).toBe('/story/recaps/october?play=1');
    expect(card.textContent).toContain(recaps.shortTitle);
    fireEvent.click(card);
    await screen.findByText('Recap reader');
    cleanup();
    renderDiscover(lead('2026-11-02'));
    await screen.findAllByText(coupleExperiences.entries.happiness.title);
    expect(recapsApi.getRecapOverview).toHaveBeenCalled();
    expect(
      screen.queryByRole('link', { name: new RegExp(recaps.discoverNew) }),
    ).toBeNull();
  });

  it('shows no recap card outside the invitation window', async () => {
    vi.setSystemTime(new Date('2026-11-10T10:00:00Z'));
    renderDiscover(lead('2026-11-10'));
    await screen.findAllByText(coupleExperiences.entries.happiness.title);
    await Promise.resolve();
    expect(
      screen.queryByRole('link', { name: new RegExp(recaps.discoverNew) }),
    ).toBeNull();
  });

  it("shows today's happy moment with who shared and a quiet row for Time travel", async () => {
    presentation.proActive = true;
    reads.prompts.mockImplementation(async ({ kind }) =>
      prompts(
        kind,
        kind === 'HAPPINESS' ? [{}, { answeredByPartner: true }] : [],
      ),
    );
    renderEntry();
    await screen.findByText(
      coupleExperiences.personal.happiness.ordinaryJoy.replace(
        '{{name}}',
        'Alex',
      ),
    );
    expect(card().textContent).toContain(
      coupleExperiences.shared.partner.replace('{{name}}', 'Alex'),
    );
    expect(card().querySelectorAll('[data-shared]')).toHaveLength(1);
    expect(row().textContent).toContain(
      coupleExperiences.personal.timeTravel.unexpected.replace(
        '{{name}}',
        'Alex',
      ),
    );
    expect(row().getAttribute('href')).toBe('/story/time-travel');
    expect(reads.prompts.mock.calls[0][0]).toMatchObject({ promptSet: 2 });
  });

  it('reads nothing before Momente has painted, and nothing without Pro', async () => {
    presentation.proActive = true;
    renderEntry();
    expect(reads.prompts).not.toHaveBeenCalled();
    expect(card().textContent).toContain(
      coupleExperiences.entries.happiness.description,
    );
    await waitFor(() =>
      expect(card().querySelector('.experience-faces')).not.toBeNull(),
    );
    cleanup();
    reads.prompts.mockClear();
    presentation.proActive = false;
    renderEntry();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(reads.prompts).not.toHaveBeenCalled();
    expect(card().textContent).toContain(coupleExperiences.pro);
  });

  it('keeps both entries usable when the reads fail or someone is missing', async () => {
    presentation.proActive = true;
    reads.prompts.mockRejectedValue(new Error('offline'));
    renderEntry();
    await waitFor(() => expect(reads.prompts).toHaveBeenCalledTimes(2));
    expect(card().textContent).toContain(
      coupleExperiences.entries.happiness.description,
    );
    cleanup();
    reads.prompts.mockClear();
    reads.prompts.mockImplementation(async ({ kind }) => prompts(kind));
    reads.space.mockResolvedValue(null);
    renderEntry();
    await waitFor(() => expect(reads.prompts).toHaveBeenCalledTimes(2));
    expect(card().getAttribute('href')).toBe('/story/happiness');
    expect(row().textContent).toContain(
      coupleExperiences.entries.timeTravel.description,
    );
  });

  it('never takes Momente down when the Pro read is incomplete', () => {
    presentation.proActive = true;
    presentation.incomplete = true;
    renderEntry();
    expect(card().textContent).toContain(
      coupleExperiences.entries.happiness.description,
    );
  });

  it('shows the prompt the partner chose for the reader', async () => {
    presentation.proActive = true;
    reads.prompts.mockImplementation(async ({ kind }) => ({
      ...prompts(kind),
      giftedQuestionId: kind === 'HAPPINESS' ? 'laughter' : null,
    }));
    renderEntry();
    await screen.findByText(
      coupleExperiences.personal.happiness.laughter.replace('{{name}}', 'Alex'),
    );
    expect(card().textContent).toContain(
      coupleExperiences.gift.label.replace('{{name}}', 'Alex'),
    );
  });
});
