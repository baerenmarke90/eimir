// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type {
  WhoOfUsParticipant,
  WhoOfUsSession,
} from '../client/whoOfUsSession';
import * as whoOfUsSession from '../client/whoOfUsSession';
import games from '../i18n/locales/games';
import { SubpageNavigation } from './SubpageNavigation';
import { WhoOfUsGamePanel } from './WhoOfUsGamePanel';

const PARTICIPANTS: readonly [WhoOfUsParticipant, WhoOfUsParticipant] = [
  { id: 'lea-id', displayName: 'Lea' },
  { id: 'alex-id', displayName: 'Alex' },
];

function renderPanel({
  strictMode = false,
  onExit = () => undefined,
}: {
  strictMode?: boolean;
  onExit?: () => void;
} = {}) {
  const ui = (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={['/games/who-of-us']}>
        <SubpageNavigation>
          <WhoOfUsGamePanel
            apiBaseUrl="http://api.example.test"
            accessToken="test-token"
            spaceId="space"
            onExit={onExit}
            loadParticipants={async () => PARTICIPANTS}
          />
        </SubpageNavigation>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(strictMode ? <StrictMode>{ui}</StrictMode> : ui);
}

describe('WhoOfUsGamePanel', () => {
  it('keeps one safe upper-left return after finishing the game', async () => {
    const selection = vi
      .spyOn(whoOfUsSession, 'selectWhoOfUsQuestions')
      .mockReturnValue([whoOfUsSession.WHO_OF_US_QUESTION_IDS[0]]);
    const onExit = vi.fn();
    const view = renderPanel({ onExit });
    try {
      for (const responder of PARTICIPANTS) {
        fireEvent.click(
          await screen.findByRole('button', {
            name: games.whoOfUs.choiceAria
              .replace('{{responder}}', responder.displayName)
              .replace('{{choice}}', PARTICIPANTS[0].displayName),
          }),
        );
        if (responder === PARTICIPANTS[0]) {
          fireEvent.click(
            await screen.findByRole('button', {
              name: games.whoOfUs.handoffConfirm.replace(
                '{{name}}',
                PARTICIPANTS[1].displayName,
              ),
            }),
          );
        }
      }
      fireEvent.click(
        screen.getByRole('button', { name: games.whoOfUs.continue }),
      );
      await screen.findByRole('heading', { name: games.whoOfUs.finishTitle });
      expect(
        view.container.querySelectorAll('.task-back-control'),
      ).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: games.whoOfUs.back }));
      expect(onExit).toHaveBeenCalledOnce();
    } finally {
      view.unmount();
      selection.mockRestore();
    }
  });

  it.each([false, true])(
    'preserves an answer at the first DOM commit and disposes the session (StrictMode=%s)',
    async (strictMode) => {
      const sessions: WhoOfUsSession[] = [];
      const createSession = whoOfUsSession.createLocalWhoOfUsSession;
      const factory = vi
        .spyOn(whoOfUsSession, 'createLocalWhoOfUsSession')
        .mockImplementation(() => {
          const session = createSession();
          vi.spyOn(session, 'dispose');
          sessions.push(session);
          return session;
        });
      let observer: MutationObserver | null = null;
      let view: ReturnType<typeof renderPanel> | null = null;
      try {
        let clicks = 0;
        // Exercise the real consumer before its passive subscription can run.
        observer = new MutationObserver(() => {
          const choice = screen.queryByRole('button', {
            name: games.whoOfUs.choiceAria
              .replace('{{responder}}', PARTICIPANTS[0].displayName)
              .replace('{{choice}}', PARTICIPANTS[0].displayName),
          });
          if (!choice) return;
          observer?.disconnect();
          clicks += 1;
          fireEvent.click(choice);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        view = renderPanel({ strictMode });
        await waitFor(() => expect(clicks).toBe(1));

        const session = sessions.at(-1);
        if (!session) throw new Error('The game did not create a session.');
        expect(session.dispose).not.toHaveBeenCalled();
        expect(session.getSnapshot().phase).toBe('handoff');
        expect(session.getSnapshot().reveal).toBeNull();
        expect(sessions).toHaveLength(strictMode ? 2 : 1);
        for (const replaySession of sessions.slice(0, -1)) {
          expect(replaySession.dispose).toHaveBeenCalledOnce();
        }

        const confirm = await screen.findByRole('button', {
          name: games.whoOfUs.handoffConfirm.replace(
            '{{name}}',
            PARTICIPANTS[1].displayName,
          ),
        });
        expect(screen.queryByText(games.whoOfUs.choosePrompt)).toBeNull();
        expect(document.querySelector('.who-of-us-question')).toBeNull();
        expect(document.querySelector('.who-of-us-reveal-answers')).toBeNull();
        fireEvent.click(confirm);
        const secondChoice = await screen.findByRole('button', {
          name: games.whoOfUs.choiceAria
            .replace('{{responder}}', PARTICIPANTS[1].displayName)
            .replace('{{choice}}', PARTICIPANTS[0].displayName),
        });
        expect(document.querySelector('.who-of-us-reveal-answers')).toBeNull();
        fireEvent.click(secondChoice);
        await screen.findByText(games.whoOfUs.sameTitle);
        expect(session.getSnapshot().reveal?.firstAnswerPartnerId).toBe(
          PARTICIPANTS[0].id,
        );

        view.unmount();
        for (const disposedSession of sessions) {
          expect(disposedSession.dispose).toHaveBeenCalledOnce();
          const snapshot = disposedSession.getSnapshot();
          disposedSession.dispatch({ type: 'CONTINUE' });
          disposedSession.restart();
          expect(disposedSession.getSnapshot()).toBe(snapshot);
        }
      } finally {
        observer?.disconnect();
        view?.unmount();
        factory.mockRestore();
      }
    },
  );

  it('marks the reveal card with a neutral same/different outcome, never a score', async () => {
    renderPanel();

    async function answerRound(
      firstResponder: WhoOfUsParticipant,
      firstChoiceName: string,
      secondResponder: WhoOfUsParticipant,
      secondChoiceName: string,
    ): Promise<void> {
      await screen.findByText(games.whoOfUs.choosePrompt);
      fireEvent.click(
        screen.getByRole('button', {
          name: games.whoOfUs.choiceAria
            .replace('{{responder}}', firstResponder.displayName)
            .replace('{{choice}}', firstChoiceName),
        }),
      );

      fireEvent.click(
        await screen.findByRole('button', {
          name: games.whoOfUs.handoffConfirm.replace(
            '{{name}}',
            secondResponder.displayName,
          ),
        }),
      );

      await screen.findByText(games.whoOfUs.choosePrompt);
      fireEvent.click(
        screen.getByRole('button', {
          name: games.whoOfUs.choiceAria
            .replace('{{responder}}', secondResponder.displayName)
            .replace('{{choice}}', secondChoiceName),
        }),
      );
    }

    const [lea, alex] = PARTICIPANTS;

    // Round 1: Lea answers first. Both pick Lea -> agreement.
    await answerRound(lea, lea.displayName, alex, lea.displayName);
    await screen.findByText(games.whoOfUs.sameTitle);
    expect(
      document.querySelector('.who-of-us-reveal')?.getAttribute('data-outcome'),
    ).toBe('same');
    expect(screen.queryByText(games.whoOfUs.differentTitle)).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: games.whoOfUs.continue }),
    );

    // Round 2: responders alternate, so Alex answers first this time.
    await answerRound(alex, alex.displayName, lea, lea.displayName);
    await screen.findByText(games.whoOfUs.differentTitle);
    expect(
      document.querySelector('.who-of-us-reveal')?.getAttribute('data-outcome'),
    ).toBe('different');
    expect(screen.queryByText(games.whoOfUs.sameTitle)).toBeNull();
  });
});
