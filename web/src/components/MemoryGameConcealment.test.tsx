// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  isMemoryHiddenDuringGame,
  MEMORY_HIDDEN_DURING_GAME,
} from '../client/memoryConcealment';
import { ClientProblemError } from '../client/problemDetails';
import { i18n } from '../i18n';
import { HiddenMemoryNotice, HiddenMomentsNote } from './MemoryGameConcealment';

afterEach(cleanup);

describe('Moments an open "Was war zuerst?" game keeps hidden (#2483)', () => {
  it('recognizes only the concealment refusal', () => {
    expect(
      isMemoryHiddenDuringGame(
        new ClientProblemError('conflict', 409, MEMORY_HIDDEN_DURING_GAME),
      ),
    ).toBe(true);
    expect(
      isMemoryHiddenDuringGame(
        new ClientProblemError('conflict', 409, 'RESOURCE_VERSION_CONFLICT'),
      ),
    ).toBe(false);
    expect(isMemoryHiddenDuringGame(new Error('offline'))).toBe(false);
  });

  it('names the game, never the Moment, and leads to it', () => {
    render(
      <MemoryRouter>
        <HiddenMemoryNotice />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: i18n.t('memoryConcealment.detailTitle'),
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: i18n.t('memoryConcealment.toGame') })
        .getAttribute('href'),
    ).toBe('/games/our-moments');
  });

  it('shows the quiet Timeline note only while Moments are in play', () => {
    const { rerender } = render(
      <MemoryRouter>
        <HiddenMomentsNote count={0} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('note')).toBeNull();
    rerender(
      <MemoryRouter>
        <HiddenMomentsNote count={4} />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', {
      name: i18n.t('memoryConcealment.timelineNote', { count: 4 }),
    });
    expect(link.getAttribute('href')).toBe('/games/our-moments');
    expect(link.textContent).toContain('4');
  });
});
