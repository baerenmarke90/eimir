// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROLES,
  type FakeMediaQuery,
  installReducedMotion,
  setMotionRoles,
} from '../motion/__fixtures__/fakeAnimation';
import { resetPlayRegistryForTests } from '../motion/playRegistry';
import { invalidateMotionTokens } from '../motion/tokens';
import { CollapsibleSearch } from './CollapsibleSearch';

function Search() {
  const [value, setValue] = useState('');
  return (
    <div className="planen-panel">
      <CollapsibleSearch
        label="Search"
        clearLabel="Clear"
        value={value}
        onChange={setValue}
      />
    </div>
  );
}

function toggle() {
  return document.querySelector<HTMLButtonElement>('.planen-search-toggle');
}

let reduced: FakeMediaQuery;
let clearRoles: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  reduced = installReducedMotion(false);
  clearRoles = setMotionRoles(DEFAULT_ROLES);
  invalidateMotionTokens();
  resetPlayRegistryForTests();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  reduced.restore();
  clearRoles();
  invalidateMotionTokens();
});

describe('CollapsibleSearch toggle entrance (Motion Contract M3, M5)', () => {
  it('grows in once per session, never again after a close or a remount', () => {
    const first = render(<Search />);
    expect(toggle()?.dataset.motionEnter).toBe('fade');

    // Open the search, then leave the empty field: it folds away and the
    // icon returns at rest.
    act(() => toggle()?.click());
    const field = document.querySelector('input') as HTMLInputElement;
    act(() => field.focus());
    act(() => field.blur());
    const search = document.querySelector('search') as HTMLElement;
    expect(search.classList.contains('is-closing')).toBe(true);
    // jsdom has no AnimationEvent; React then listens to the prefixed name.
    act(() => {
      fireEvent(search, new Event('webkitAnimationEnd', { bubbles: true }));
    });
    expect(toggle()).not.toBeNull();
    expect(toggle()?.dataset.motionEnter).toBeUndefined();

    // A revisit mounts a new search in the same session: the icon is there.
    first.unmount();
    render(<Search />);
    expect(toggle()).not.toBeNull();
    expect(toggle()?.dataset.motionEnter).toBeUndefined();
  });

  it('shows the icon at rest with reduced motion', () => {
    reduced.set(true);
    invalidateMotionTokens();
    render(<Search />);
    expect(toggle()?.dataset.motionEnter).toBeUndefined();
  });
});
