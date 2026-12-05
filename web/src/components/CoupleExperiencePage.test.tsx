// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoupleExperienceQuestionState } from '../api/generated/models/CoupleExperienceQuestionState';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import type { SpaceEntitlementView } from '../api/generated/models/SpaceEntitlementView';
import type { CoupleExperience } from '../client/coupleExperiences';
import copy from '../i18n/locales/coupleExperiences';
import { CoupleExperiencePage } from './CoupleExperiencePage';
import type { MemoryCreatePageProps } from './MemoryCreatePage';

const composer = vi.hoisted(() => ({
  props: null as MemoryCreatePageProps | null,
}));
vi.mock('./MemoryCreatePage', () => ({
  MemoryCreatePage: (props: MemoryCreatePageProps) => {
    composer.props = props;
    return <div data-testid="composer" />;
  },
}));
vi.mock('../client/useMemberAvatarUrl', () => ({
  useMemberAvatarUrl: () => null,
}));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  composer.props = null;
});

const IDS = {
  happiness: ['warmWords', 'ordinaryJoy', 'laughter'],
  timeTravel: ['firstMeeting', 'unexpected', 'oldSong'],
} as const;

const answer = (
  id: string,
  author: 'a' | 'b',
  body: string,
  attachments: unknown[] = [],
) => ({
  id,
  body,
  author: { id: author, displayName: author === 'a' ? 'Lea Own' : 'Alex Two' },
  version: 1,
  capabilities: { canEdit: author === 'a', canDelete: author === 'a' },
  attachments,
});

const entry = (
  id: string,
  title: string,
  answers: ReturnType<typeof answer>[],
  createdAt = new Date('2026-10-01T10:00:00Z'),
) =>
  ({
    id,
    title,
    body: '',
    experienceKind: 'HAPPINESS',
    author: answers[0]?.author ?? { id: 'b', displayName: 'Alex Two' },
    createdAt,
    happenedOn: null,
    attachments: [],
    experienceAnswers: answers,
  }) as unknown as MemoryDetail;

const state = (
  questionId: string,
  mine: boolean,
  partner: boolean,
  memoryId?: string,
): CoupleExperienceQuestionState => ({
  questionId,
  answeredByMe: mine,
  answeredByPartner: partner,
  memoryId,
});

function setup(
  kind: CoupleExperience = 'happiness',
  {
    pro = true,
    couple = true,
    promptsFail = false,
    ids = IDS[kind] as readonly string[],
    states = [],
    entries = [],
    memory,
    canGift = false,
    gifted,
    giftedIn = kind,
    games = {
      giveExperiencePrompt: vi.fn(async () => undefined),
      markGameNoticesRead: vi.fn(async () => undefined),
    },
    route = kind === 'happiness' ? '/story/happiness' : '/story/time-travel',
  }: {
    pro?: boolean;
    couple?: boolean;
    promptsFail?: boolean;
    ids?: readonly string[];
    states?: CoupleExperienceQuestionState[];
    entries?: MemoryDetail[];
    memory?: () => Promise<MemoryDetail>;
    canGift?: boolean;
    gifted?: string;
    giftedIn?: CoupleExperience;
    games?: Record<
      'giveExperiencePrompt' | 'markGameNoticesRead',
      ReturnType<typeof vi.fn>
    >;
    route?: string;
  } = {},
) {
  const page = (shown: CoupleExperience) => (
    <CoupleExperiencePage
      kind={shown}
      accountId="a"
      apiBaseUrl=""
      accessToken="test"
      spaceId="space"
      loadMemoryImage={async () => {
        throw new Error('no image');
      }}
      loadEntitlement={async () =>
        ({
          capabilities: pro ? ['games.couple'] : [],
        }) as SpaceEntitlementView
      }
      loadParticipants={async () =>
        couple
          ? [
              { id: 'a', displayName: 'Lea Own' },
              { id: 'b', displayName: 'Alex Two' },
            ]
          : null
      }
      loadHistory={async () => ({
        items: entries,
        hasMore: false,
        nextCursor: null,
      })}
      loadMemory={memory}
      games={games as never}
      loadQuestions={async (asked) => {
        if (promptsFail) throw new Error('Prompts temporarily unavailable');
        return {
          kind: asked === 'happiness' ? 'HAPPINESS' : 'TIME_TRAVEL',
          localDate: new Date('2026-12-01'),
          questionIds: [...(asked === kind ? ids : IDS[asked])],
          questionStates: asked === kind ? states : [],
          refreshAfterSeconds: 3600,
          canGift,
          giftedQuestionId: asked === giftedIn ? (gifted ?? null) : null,
        };
      }}
    />
  );
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/story/happiness" element={page('happiness')} />
          <Route path="/story/happiness/new" element={page('happiness')} />
          <Route path="/story/time-travel" element={page('timeTravel')} />
          <Route path="/story/time-travel/new" element={page('timeTravel')} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.findByRole('button', { name });
const invitation = async () =>
  (await screen.findByRole('heading', { level: 2, name: /\?$/ })).textContent;

describe('Time for the two of you', () => {
  it('is one page with two tabs that keep their names', async () => {
    setup('timeTravel');
    expect(
      (await screen.findByRole('heading', { level: 1 })).textContent,
    ).toContain(copy.title);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      copy.entries.happiness.title,
      copy.entries.timeTravel.title,
    ]);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft' });
    await waitFor(() =>
      expect(
        screen
          .getByRole('tab', { name: copy.entries.happiness.title })
          .getAttribute('aria-selected'),
      ).toBe('true'),
    );
  });

  it('shows one prompt at a time, addressed by name, and cycles the three', async () => {
    setup();
    expect(await invitation()).toBe(
      copy.personal.happiness.warmWords.replace('{{name}}', 'Alex'),
    );
    // Nobody shared anything yet: the faces stand alone, without a sentence.
    const faces = document.querySelector('.experience-faces');
    expect(faces).not.toBeNull();
    expect(faces?.lastElementChild?.textContent).toBe('');
    const other = await button(copy.other);
    fireEvent.click(other);
    expect(await invitation()).toBe(
      copy.personal.happiness.ordinaryJoy.replace('{{name}}', 'Alex'),
    );
    fireEvent.click(other);
    expect(await invitation()).toBe(
      copy.personal.happiness.laughter.replace('{{name}}', 'Alex'),
    );
    fireEvent.click(other);
    expect(await invitation()).toContain('Alex');
  });

  it('shows what the partner shared at once and invites without a condition', async () => {
    setup('happiness', {
      states: [
        state('warmWords', false, false),
        state('ordinaryJoy', false, true, 'waiting'),
        state('laughter', false, false),
      ],
      entries: [
        entry('waiting', copy.questions.happiness.ordinaryJoy, [
          answer('w', 'b', 'The peaches at the market.'),
        ]),
      ],
    });
    expect(await invitation()).toBe(
      copy.personal.happiness.ordinaryJoy.replace('{{name}}', 'Alex'),
    );
    expect(await screen.findByText('The peaches at the market.')).toBeTruthy();
    expect(
      screen.getByText(copy.shared.partner.replace('{{name}}', 'Alex')),
    ).toBeTruthy();
    expect(await button(copy.addOwnAnswer)).toBeTruthy();
    // It stands in the card, so the list below does not repeat it.
    expect(screen.getAllByText('The peaches at the market.')).toHaveLength(1);
  });

  it('reads a share of today that is not in the first history page', async () => {
    setup('happiness', {
      states: [state('warmWords', false, true, 'far')],
      memory: async () => entry('far', 'x?', [answer('f', 'b', 'Far away.')]),
    });
    expect(await screen.findByText('Far away.')).toBeTruthy();
  });

  it('still invites when the words of the partner cannot be read', async () => {
    setup('happiness', {
      states: [state('warmWords', false, true, 'gone')],
      memory: async () => {
        throw new Error('unavailable');
      },
    });
    expect(
      await screen.findByText(
        copy.partnerWordsUnavailable.replace('{{name}}', 'Alex'),
      ),
    ).toBeTruthy();
    expect(await button(copy.addOwnAnswer)).toBeTruthy();
  });

  it('writes inside the card, under a title that names nobody', async () => {
    setup();
    fireEvent.click(await button(copy.tell));
    await screen.findByTestId('composer');
    expect(await invitation()).toContain('Alex');
    expect(composer.props?.experienceQuestion).toBe(
      copy.questions.happiness.warmWords,
    );
    expect(composer.props?.experienceQuestionId).toBe('warmWords');
    expect(composer.props?.experienceReply).toBeUndefined();
    expect(composer.props?.partnerName).toBe('Alex');
    expect(screen.queryByRole('button', { name: copy.other })).toBeNull();
  });

  it('joins the thread of the partner when sharing too', async () => {
    const waiting = entry('waiting', 'Stored title?', [
      answer('w', 'b', 'Words.'),
    ]);
    setup('happiness', {
      states: [state('warmWords', false, true, 'waiting')],
      entries: [waiting],
    });
    fireEvent.click(await button(copy.addOwnAnswer));
    await screen.findByTestId('composer');
    expect(composer.props?.experienceReply?.id).toBe('waiting');
    // Inspired by the partner's words: they stay in sight while writing.
    expect(screen.getByText('Words.')).toBeTruthy();
  });

  it('shows both texts after sharing and offers to share something more', async () => {
    setup();
    fireEvent.click(await button(copy.tell));
    await screen.findByTestId('composer');
    composer.props?.inline?.onShared(
      entry('new', copy.questions.happiness.warmWords, [
        answer('n', 'a', 'Thank you for the coffee.'),
        answer('m', 'b', 'You make me laugh.'),
      ]),
    );
    expect(await screen.findByText('Thank you for the coffee.')).toBeTruthy();
    expect(screen.getByText('You make me laugh.')).toBeTruthy();
    expect(screen.getByText(copy.shared.both)).toBeTruthy();
    fireEvent.click(await button(copy.shareMore));
    expect(await invitation()).toBe(
      copy.personal.happiness.ordinaryJoy.replace('{{name}}', 'Alex'),
    );
  });

  it('asks the composer before another tab takes the card', async () => {
    setup();
    fireEvent.click(await button(copy.tell));
    await screen.findByTestId('composer');
    const leave = vi.fn();
    if (composer.props?.inline) composer.props.inline.closeRef.current = leave;
    fireEvent.click(
      screen.getByRole('tab', { name: copy.entries.timeTravel.title }),
    );
    expect(leave).toHaveBeenCalledOnce();
    expect(screen.getByTestId('composer')).toBeTruthy();
    leave.mock.calls[0][0]();
    await waitFor(() =>
      expect(
        screen
          .getByRole('tab', { name: copy.entries.timeTravel.title })
          .getAttribute('aria-selected'),
      ).toBe('true'),
    );
  });

  it('follows a draft back to the prompt it belongs to', async () => {
    setup();
    fireEvent.click(await button(copy.tell));
    await screen.findByTestId('composer');
    composer.props?.inline?.onResumed('Kept title?', 'laughter');
    await waitFor(async () =>
      expect(await invitation()).toBe(
        copy.personal.happiness.laughter.replace('{{name}}', 'Alex'),
      ),
    );
  });

  it('keeps free writing in the overflow menu', async () => {
    setup();
    fireEvent.click(await button(copy.menu));
    const free = await screen.findByRole('button', {
      name: copy.free.happiness,
    });
    fireEvent.click(free);
    await screen.findByTestId('composer');
    expect(composer.props?.inline).toBeUndefined();
    expect(composer.props?.experienceQuestion).toBeUndefined();
  });

  it('keeps the old links to one prompt working', async () => {
    setup('happiness', { route: '/story/happiness/new?question=charm' });
    await screen.findByTestId('composer');
    expect(composer.props?.experienceQuestion).toBe(
      copy.questions.happiness.charm,
    );
    expect(composer.props?.experienceQuestionId).toBe('charm');
  });

  it('still words the prompts of an older server', async () => {
    setup('happiness', { ids: ['music', 'sharedPause', 'charm'] });
    expect(
      await screen.findByRole('heading', {
        name: copy.questions.happiness.music,
      }),
    ).toBeTruthy();
  });

  it.each([
    ['a failed read', { promptsFail: true }],
    ['prompts this version cannot word', { ids: ['future', 'b', 'c'] }],
  ])('keeps the menu and the shared entries after %s', async (_, options) => {
    setup('happiness', {
      ...options,
      entries: [
        entry('old', 'Old title?', [answer('o', 'b', 'A real shared note')]),
      ],
    });
    expect(await screen.findByText(copy.promptsUnavailable)).toBeTruthy();
    expect(await screen.findByText('A real shared note')).toBeTruthy();
    expect(await button(copy.menu)).toBeTruthy();
  });

  it('keeps shared entries readable without Pro', async () => {
    setup('happiness', {
      pro: false,
      entries: [
        entry('old', 'Old title?', [answer('o', 'b', 'A real shared note')]),
      ],
    });
    expect(await screen.findByText(copy.proTitle)).toBeTruthy();
    const words = await screen.findByText('A real shared note');
    expect(words.closest('a')?.getAttribute('href')).toBe(
      '/story/memories/old',
    );
    expect(screen.queryByRole('button', { name: copy.tell })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.menu })).toBeNull();
    expect(screen.queryByText(copy.addOwnAnswer)).toBeNull();
  });

  it('needs a partner for sharing without hiding retained entries', async () => {
    setup('timeTravel', {
      couple: false,
      entries: [
        entry('old', 'Old title?', [answer('o', 'b', 'A real shared note')]),
      ],
    });
    expect(
      await screen.findByText(copy.session.coupleRequiredTitle),
    ).toBeTruthy();
    expect(await screen.findByText('A real shared note')).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.menu })).toBeNull();
  });

  it('lists earlier entries newest first, both texts next to each other with their day', async () => {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 86_400_000);
    setup('happiness', {
      entries: [
        entry(
          'both',
          'First?',
          [answer('x', 'b', 'Theirs.'), answer('y', 'a', 'Mine.')],
          yesterday,
        ),
        entry(
          'theirs',
          'Second?',
          [answer('z', 'b', 'Only theirs.')],
          new Date(Date.UTC(2024, 1, 10, 12)),
        ),
      ],
    });
    const list = await screen.findByRole('list', { name: copy.history });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    // The reader's own words come first, whoever shared first.
    const voices = [...items[0].querySelectorAll('.experience-voice')];
    expect(voices.map((voice) => voice.textContent)).toEqual([
      `${copy.you}Mine.`,
      'AlexTheirs.',
    ]);
    expect(items[0].querySelector('time')?.textContent).toBe(
      copy.days.yesterday,
    );
    expect(items[1].querySelector('time')?.textContent).toContain('2024');
    expect(
      within(items[1])
        .getByRole('link', { name: copy.addOwnAnswer })
        .getAttribute('href'),
    ).toBe('/story/happiness/new?replyTo=theirs');
    expect(within(items[0]).queryByText(copy.addOwnAnswer)).toBeNull();
  });
});

describe('surprising the partner with a prompt', () => {
  const calls = () => ({
    giveExperiencePrompt: vi.fn(async () => undefined),
    markGameNoticesRead: vi.fn(async () => undefined),
  });
  const action = copy.gift.action.replace('{{name}}', 'Alex');
  const openMenu = async () => fireEvent.click(await button(copy.menu));
  const menuRow = () =>
    screen.queryByRole('button', { name: new RegExp(action) });

  it('gives exactly the prompt in the card and says so', async () => {
    const games = calls();
    setup('happiness', { canGift: true, games });
    fireEvent.click(await button(copy.other));
    await openMenu();
    fireEvent.click(
      await screen.findByRole('button', { name: new RegExp(action) }),
    );
    await waitFor(() =>
      expect(games.giveExperiencePrompt).toHaveBeenCalledWith({
        spaceId: 'space',
        kind: 'HAPPINESS',
        experiencePromptGiftRequest: { questionId: 'ordinaryJoy' },
      }),
    );
    const sent = copy.gift.sent.replace('{{name}}', 'Alex');
    expect((await screen.findByText(sent)).getAttribute('role')).toBe('status');
    expect(games.markGameNoticesRead).not.toHaveBeenCalled();
  });

  it('says when it did not work and keeps the page', async () => {
    const games = calls();
    games.giveExperiencePrompt.mockRejectedValue(new Error('offline'));
    setup('happiness', { canGift: true, games });
    await screen.findByRole('button', { name: copy.tell });
    await openMenu();
    fireEvent.click(
      await screen.findByRole('button', { name: new RegExp(action) }),
    );
    expect(await screen.findByText(copy.gift.failed)).toBeTruthy();
    expect(await button(copy.tell)).toBeTruthy();
  });

  it.each([
    ['one was given today or the server is older', { canGift: false }],
    [
      'the partner already shared',
      { canGift: true, partner: true, mine: false },
    ],
    [
      'the reader already shared',
      { canGift: true, partner: false, mine: true },
    ],
  ])(
    'is not offered when %s',
    async (_, {
      canGift,
      partner,
      mine,
    }: {
      canGift: boolean;
      partner?: boolean;
      mine?: boolean;
    }) => {
      setup('happiness', {
        canGift,
        states: [state('warmWords', mine ?? false, partner ?? false, 'x')],
        memory: async () =>
          entry('x', 'X?', [answer('x', mine ? 'a' : 'b', 'W.')]),
      });
      await invitation();
      await openMenu();
      await screen.findByRole('button', { name: copy.free.happiness });
      expect(menuRow()).toBeNull();
    },
  );

  it('leads with the prompt the partner chose, by name, and handles its notice', async () => {
    const games = calls();
    setup('happiness', { gifted: 'laughter', games });
    const label = copy.gift.label.replace('{{name}}', 'Alex');
    expect(await screen.findByText(label)).toBeTruthy();
    expect(await invitation()).toBe(
      copy.personal.happiness.laughter.replace('{{name}}', 'Alex'),
    );
    await waitFor(() =>
      expect(games.markGameNoticesRead).toHaveBeenCalledWith(
        { spaceId: 'space', surface: 'TIME_FOR_YOU' },
        expect.anything(),
      ),
    );
    fireEvent.click(await button(copy.other));
    expect(screen.queryByText(label)).toBeNull();
  });

  it('marks nothing in the other tab', async () => {
    setup('happiness', { gifted: 'oldSong', giftedIn: 'timeTravel' });
    expect(await invitation()).toContain('Alex');
    expect(
      screen.queryByText(copy.gift.label.replace('{{name}}', 'Alex')),
    ).toBeNull();
  });

  it('no longer marks a chosen prompt the reader took up', async () => {
    setup('happiness', {
      gifted: 'warmWords',
      states: [state('warmWords', true, false, 'x')],
      memory: async () => entry('x', 'X?', [answer('x', 'a', 'W.')]),
    });
    expect(await screen.findByText('W.')).toBeTruthy();
    expect(
      screen.queryByText(copy.gift.label.replace('{{name}}', 'Alex')),
    ).toBeNull();
  });
});

describe('prompts', () => {
  const kinds = ['happiness', 'timeTravel'] as const;
  it.each(kinds)(
    'words sixty prompts of %s beside the retired ones',
    (kind) => {
      const retired = ['music', 'sharedPause'];
      const ids = Object.keys(copy.questions[kind]).filter(
        (id) => !retired.includes(id),
      );
      expect(ids).toHaveLength(60);
      const stored = copy.questions[kind] as Record<string, string>;
      for (const id of ids) {
        expect(stored[id]).toMatch(/\?$/);
        expect(stored[id]).not.toContain('{{name}}');
      }
      for (const [id, wording] of Object.entries(copy.personal[kind])) {
        expect(stored[id]).toBeTruthy();
        expect(wording).toContain('{{name}}');
        // A name never takes a genitive ending.
        expect(wording).not.toMatch(/\{\{name\}\}['’s]/);
      }
    },
  );
});
