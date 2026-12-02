// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDelayedCommit } from './useDelayedCommit';

describe('useDelayedCommit', () => {
  let visibility: DocumentVisibilityState;
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility,
    );
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const setup = () => {
    const commit = vi.fn();
    const hook = renderHook(() => useDelayedCommit<string>(commit, 6000), {
      wrapper: StrictMode,
    });
    return { commit, ...hook };
  };

  it('commits only after the undo period, and once', () => {
    const { commit, result } = setup();
    act(() => result.current.start('trip'));
    expect(result.current.waiting).toBe('trip');
    act(() => void vi.advanceTimersByTime(5999));
    expect(commit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(commit.mock.calls).toEqual([['trip']]);
    expect(result.current.waiting).toBeNull();
    act(() => void vi.advanceTimersByTime(20_000));
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('commits nothing after undo, not even when the page is left', () => {
    const { commit, result, unmount } = setup();
    act(() => result.current.start('trip'));
    act(() => result.current.undo());
    expect(result.current.waiting).toBeNull();
    act(() => void vi.advanceTimersByTime(20_000));
    unmount();
    expect(commit).not.toHaveBeenCalled();
  });

  it('commits at once when the page is left', () => {
    const { commit, result, unmount } = setup();
    act(() => result.current.start('trip'));
    unmount();
    expect(commit.mock.calls).toEqual([['trip']]);
    vi.advanceTimersByTime(20_000);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('commits at once when the app goes to the background', () => {
    const { commit, result } = setup();
    act(() => result.current.start('trip'));
    visibility = 'hidden';
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(commit.mock.calls).toEqual([['trip']]);
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('commits at once when the document is unloaded', () => {
    const { commit, result } = setup();
    act(() => result.current.start('trip'));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(commit.mock.calls).toEqual([['trip']]);
  });
});
