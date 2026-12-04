// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { dismissSnackbar, postSnackbar } from '../client/snackbar';
import { Snackbar } from './Snackbar';

/** Motion Contract 4.12: the Snackbar rises in and leaves with an Exit. */

function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

/**
 * jsdom has no AnimationEvent, so React listens for the prefixed name and the
 * animation name is set on a plain event.
 */
function animationEnd(element: Element, animationName: string) {
  const event = new Event('webkitAnimationEnd', { bubbles: true });
  Object.defineProperty(event, 'animationName', { value: animationName });
  act(() => {
    element.dispatchEvent(event);
  });
}

function exiting() {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '.snackbar[data-presence="exiting"]',
    ),
  ];
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('with motion', () => {
  it('keeps the dismissed Snackbar only while its Exit plays', () => {
    motion(false);
    render(<Snackbar />);
    act(() => postSnackbar('common.close'));
    expect(screen.getByTestId('snackbar')).toBeTruthy();

    act(() => dismissSnackbar());
    expect(screen.queryByTestId('snackbar')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    const [copy] = exiting();
    expect(exiting()).toHaveLength(1);
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    expect(copy.querySelector('button')).toBeNull();

    // An Enter that ends does not release it.
    animationEnd(copy, 'eimir-motion-enter-travel');
    expect(exiting()).toHaveLength(1);

    animationEnd(copy, 'eimir-motion-exit-leave');
    expect(document.querySelector('.snackbar')).toBeNull();
  });

  it('lets the old Snackbar leave under a new one', () => {
    motion(false);
    render(<Snackbar />);
    act(() => postSnackbar('common.close'));
    act(() => postSnackbar('common.cancel'));

    expect(screen.getAllByTestId('snackbar')).toHaveLength(1);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(exiting()).toHaveLength(1);
  });

  it('retains at most one leaving copy', () => {
    motion(false);
    render(<Snackbar />);
    act(() => postSnackbar('common.close'));
    act(() => postSnackbar('common.cancel'));
    act(() => postSnackbar('common.save'));

    expect(screen.getAllByTestId('snackbar')).toHaveLength(1);
    expect(exiting()).toHaveLength(1);
  });
});

describe('with reduced motion', () => {
  it('removes the Snackbar at once', () => {
    motion(true);
    render(<Snackbar />);
    act(() => postSnackbar('common.close'));
    act(() => dismissSnackbar());

    expect(document.querySelector('.snackbar')).toBeNull();
  });
});
