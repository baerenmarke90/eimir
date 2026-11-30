// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MomentPerson } from '../client/momentPeople';
import people from '../i18n/locales/people';
import { MomentPeopleField } from './MomentPeopleField';

const rows = vi.hoisted(() => ({
  value: [] as { id: string; displayName: string }[],
}));
vi.mock('../client/peopleApi', () => ({
  createPeopleApi: () => ({
    listRelatedPersonsApiV1SpacesSpaceIdRelatedPersonsGet: async () =>
      rows.value,
  }),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(cleanup);

const submitted = vi.fn();
let current: MomentPerson[] = [];

function Harness({ initial }: { initial: MomentPerson[] }) {
  const [value, setValue] = useState(initial);
  const [tool, setTool] = useState<HTMLElement | null>(null);
  current = value;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitted();
      }}
    >
      <span ref={setTool} />
      <MomentPeopleField
        apiBaseUrl=""
        accessToken="token"
        spaceId="space-1"
        value={value}
        onChange={setValue}
        disabled={false}
        toolHost={tool}
        contextHost={null}
      />
    </form>
  );
}

async function open(
  existing: { id: string; displayName: string }[],
  initial: MomentPerson[] = [],
) {
  rows.value = existing;
  submitted.mockClear();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <Harness initial={initial} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: people.with.tool }),
  );
  return (await screen.findByRole('searchbox')) as HTMLInputElement;
}
function enter(field: HTMLInputElement, name: string, options = {}) {
  fireEvent.change(field, { target: { value: name } });
  fireEvent.keyDown(field, { key: 'Enter', ...options });
}
const named = (text: string, name: string) => text.replace('{{name}}', name);

describe('who was there', () => {
  it('adds a new name with Enter and never submits the moment', async () => {
    const field = await open([]);
    await screen.findByText(people.with.empty);
    enter(field, '  Oma   Ruth ');
    expect(current).toEqual([{ name: 'Oma Ruth' }]);
    expect(field.value).toBe('');
    expect(submitted).not.toHaveBeenCalled();
    // The same name once more is not a second person by accident.
    enter(field, 'oma ruth');
    expect(current).toHaveLength(1);
  });
  it('selects an existing person with the same name and can add another', async () => {
    const field = await open([{ id: 'e', displayName: 'Elif' }]);
    await screen.findByRole('checkbox', { name: /Elif/ });
    enter(field, 'elif');
    expect(current).toEqual([{ id: 'e', name: 'Elif' }]);
    enter(field, 'elif');
    expect(current).toHaveLength(1);
    fireEvent.change(field, { target: { value: 'Elif' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(named(people.with.addAnother, 'Elif')),
      }),
    );
    expect(current).toEqual([{ id: 'e', name: 'Elif' }, { name: 'Elif' }]);
  });
  it('ignores Enter while an input method is composing', async () => {
    const field = await open([]);
    enter(field, 'Ruth', { isComposing: true });
    expect(current).toEqual([]);
  });
  it('removes exactly the chosen one of two equal names', async () => {
    await open([], [{ name: 'Tom' }, { name: 'Tom' }]);
    fireEvent.click(
      screen.getAllByRole('button', {
        name: named(people.with.remove, 'Tom'),
      })[0],
    );
    expect(current).toEqual([{ name: 'Tom' }]);
  });
  it('drops someone who was removed meanwhile and keeps new names', async () => {
    await open(
      [{ id: 'a', displayName: 'Ada' }],
      [{ id: 'gone', name: 'Gone' }, { id: 'a', name: 'Ada' }, { name: 'New' }],
    );
    await vi.waitFor(() =>
      expect(current).toEqual([{ id: 'a', name: 'Ada' }, { name: 'New' }]),
    );
  });
  it('stops at twenty people', async () => {
    const field = await open(
      [],
      Array.from({ length: 20 }, (_, index) => ({ name: `P${index}` })),
    );
    enter(field, 'One more');
    expect(current).toHaveLength(20);
    expect(
      screen.getByText(people.with.full.replace('{{count}}', '20')),
    ).toBeDefined();
  });
});
