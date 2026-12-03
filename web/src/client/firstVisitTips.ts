import { useCallback, useSyncExternalStore } from 'react';
import { useAppTourOpen } from './appTour';
import { announcePersonalSettingChange } from './personalSettingsBus';
import { usePrimaryTabActive } from './primaryTabActive';
import type { FirstVisitTipId } from './firstVisitTipIds';
import { type QuietHintCandidate, useQuietHint } from './quietHints';

/*
 * First-visit tips (Product Owner, 2026-12-03): the first time a person opens
 * a feature, one quiet tip at the top says in one sentence what it is for.
 * "Got it" hides it for good, on every device of that person.
 *
 * A tip is one candidate in the screen's quiet-hint slot (`useQuietHint`), so
 * it follows the quiet-hint limits: one hint per screen, the rise-in only when
 * nothing more important moves, and retirement after three sessions on this
 * device. A screen's own hints come first. Unlike other hints, a first-visit
 * tip may start on a day another hint started: it belongs to the first visit.
 * No tip starts while the tour is open.
 *
 * Which tips a person acknowledged follows the Account (personal setting
 * `seenTips`, see `personalSettingsSync.ts`). It holds only these fixed ids.
 * No tip starts before this app session's first settings read has settled,
 * so a tip acknowledged on another device never flashes up here.
 */
export { FIRST_VISIT_TIPS, type FirstVisitTipId } from './firstVisitTipIds';

/** The quiet-hint id of a first-visit tip. */
export function firstVisitHintId(tip: FirstVisitTipId): string {
  return `first:${tip}`;
}

const CHANGE = 'eimir:seen-tips';
/** Ids are camelCase words; the server accepts the same shape. */
const TIP_ID = /^[a-z][A-Za-z]{0,39}$/;
const MAX_TIPS = 64;

export function seenTipsKey(accountId: string): string {
  return `eimir-seen-tips-v1:${accountId}`;
}

function normalize(ids: Iterable<string>): string {
  return [...new Set(ids)]
    .filter((id) => TIP_ID.test(id))
    .sort()
    .slice(0, MAX_TIPS)
    .join(',');
}

/** A valid stored value (comma-separated ids), or `undefined`. */
export function parseSeenTips(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  const ids = value.split(',');
  if (ids.length > MAX_TIPS || !ids.every((id) => TIP_ID.test(id)))
    return undefined;
  return normalize(ids);
}

const memory = new Map<string, string>();
/** Accounts whose settings read of this app session has settled. */
const settled = new Set<string>();

/** The first personal settings read of this session is done (or not possible). */
export function markSeenTipsSettled(accountId: string): void {
  if (settled.has(accountId)) return;
  settled.add(accountId);
  window.dispatchEvent(new Event(CHANGE));
}

function readRaw(accountId: string): string {
  const key = seenTipsKey(accountId);
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    return parseSeenTips(localStorage.getItem(key)) ?? '';
  } catch {
    return '';
  }
}

function writeRaw(accountId: string, value: string): void {
  const key = seenTipsKey(accountId);
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    // Without storage the choice lasts for this app session.
    memory.set(key, value);
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function readSeenTips(accountId: string): ReadonlySet<string> {
  const raw = readRaw(accountId);
  return new Set(raw ? raw.split(',') : []);
}

/** "Got it": the tip stays hidden here and on the person's other devices. */
export function markTipSeen(accountId: string, tip: FirstVisitTipId): void {
  const current = readRaw(accountId);
  const next = normalize([...(current ? current.split(',') : []), tip]);
  if (next === current) return;
  writeRaw(accountId, next);
  announcePersonalSettingChange(seenTipsKey(accountId));
}

/**
 * Applies the Account's saved value from another device without echoing it
 * back. Tips seen on this device stay seen: the two sets are joined.
 */
export function applySyncedSeenTips(accountId: string, value: string): void {
  const current = readRaw(accountId);
  const joined = normalize([
    ...(current ? current.split(',') : []),
    ...(value ? value.split(',') : []),
  ]);
  if (joined !== current) writeRaw(accountId, joined);
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGE, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener('storage', listener);
  };
}

/** The seen ids, or `null` while this session's settings read is pending. */
function useSeenTipsRaw(accountId: string | undefined): string | null {
  return useSyncExternalStore(
    subscribe,
    () => (accountId && settled.has(accountId) ? readRaw(accountId) : null),
    () => null,
  );
}

export interface FirstVisitTipRequest {
  tip: FirstVisitTipId;
  /** The feature is on screen in the state the tip explains. */
  eligible?: boolean;
}

/**
 * The screen's one quiet-hint slot with its first-visit tips after the
 * screen's own hints (`others`, in priority order).
 *
 * `tip` is the first-visit tip to show, if the slot went to one; `activeId`
 * is the slot's id for the screen's own hints.
 */
export function useQuietHintWithTips(
  accountId: string | undefined,
  spaceId: string | undefined,
  tips: readonly FirstVisitTipRequest[],
  others: readonly QuietHintCandidate[] = [],
) {
  const seen = useSeenTipsRaw(accountId);
  const tourOpen = useAppTourOpen();
  // A kept tab that is hidden is not the screen the person sees.
  const tabActive = usePrimaryTabActive();
  const known = seen !== null;
  const seenIds = new Set(seen ? seen.split(',') : []);
  const hint = useQuietHint(accountId, spaceId, [
    ...others,
    ...tips.map(
      ({ tip, eligible = true }): QuietHintCandidate => ({
        id: firstVisitHintId(tip),
        eligible: eligible && known && tabActive && !tourOpen,
        used: seenIds.has(tip),
        firstVisit: true,
      }),
    ),
  ]);
  const { activeId, dismiss } = hint;
  const tip =
    tips.find(({ tip }) => activeId === firstVisitHintId(tip))?.tip ?? null;
  const dismissTip = useCallback(() => {
    if (accountId && tip) markTipSeen(accountId, tip);
    dismiss();
  }, [accountId, dismiss, tip]);
  return {
    activeId,
    dismiss,
    tip,
    dismissTip,
  };
}

/** One screen, one first-visit tip and no other hint. */
export function useFirstVisitTip(
  accountId: string | undefined,
  spaceId: string | undefined,
  tip: FirstVisitTipId,
  eligible = true,
) {
  const slot = useQuietHintWithTips(accountId, spaceId, [{ tip, eligible }]);
  return { shown: slot.tip === tip, dismiss: slot.dismissTip };
}

/** Test seam: forget the session-only copies. */
export function resetSeenTipsForTests(): void {
  memory.clear();
  settled.clear();
}
