import { useCallback, useState, useSyncExternalStore } from 'react';
import { useAppTourOpen } from './appTour';
import { FIRST_VISIT_TIPS, type FirstVisitTipId } from './firstVisitTipIds';
import { announcePersonalSettingChange } from './personalSettingsBus';
import { usePrimaryTabActive } from './primaryTabActive';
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
 *
 * A screen decides whether tips may show when the person arrives on it, from
 * what this device knows at that moment: the copy kept from an earlier
 * settled read, or this app session's read once it settled. Without either,
 * no tip starts during that visit, also not when the read settles later: a
 * tip inserted then pushed the screen's content down while the person was
 * reading or about to tap it (layout shift). On a device that never
 * finished a settings read, the screen therefore shows its tip on a later
 * visit.
 *
 * Turning the tips off (Product Owner, 2026-12-03): right after the "Got it"
 * that brings the acknowledged tips to three, the freed slot asks once
 * whether to show further tips. The answer is stored as a marker id in the
 * same `seenTips` value, so the question never returns on any device:
 * "No more tips" adds every tip id and `tipsOff` (which also hides tips a
 * later release adds), "Keep showing" adds `tipsOfferAnswered`.
 */
export { FIRST_VISIT_TIPS, type FirstVisitTipId };

/** Marker: the person turned the first-visit tips off. */
export const TIPS_OFF = 'tipsOff';
/** Marker: the person chose to keep seeing the tips. */
export const TIPS_OFFER_ANSWERED = 'tipsOfferAnswered';
/** Acknowledged tips after which the turn-off question is asked. */
export const TIPS_OFFER_AFTER = 3;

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
/** Accounts whose settings read settled on this device in an earlier session. */
const knownHere = new Map<string, boolean>();

export function seenTipsKnownKey(accountId: string): string {
  return `eimir-seen-tips-known-v1:${accountId}`;
}

function knownOnDevice(accountId: string): boolean {
  const kept = knownHere.get(accountId);
  if (kept !== undefined) return kept;
  let known = false;
  try {
    known = localStorage.getItem(seenTipsKnownKey(accountId)) === '1';
  } catch {
    // Without storage only this app session's read counts.
  }
  knownHere.set(accountId, known);
  return known;
}
/** Accounts whose last "Got it" in this app session asks the question. */
const offerPending = new Set<string>();

function splitIds(raw: string): string[] {
  return raw ? raw.split(',') : [];
}

/** The turn-off question was answered, here or on another device. */
function offerAnswered(ids: readonly string[]): boolean {
  return ids.includes(TIPS_OFF) || ids.includes(TIPS_OFFER_ANSWERED);
}

function acknowledgedTips(ids: readonly string[]): number {
  return ids.filter((id) =>
    (FIRST_VISIT_TIPS as readonly string[]).includes(id),
  ).length;
}

/** The first personal settings read of this session is done (or not possible). */
export function markSeenTipsSettled(accountId: string): void {
  if (settled.has(accountId)) return;
  settled.add(accountId);
  knownHere.set(accountId, true);
  try {
    localStorage.setItem(seenTipsKnownKey(accountId), '1');
  } catch {
    // The session-only flag above still applies.
  }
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
  const next = normalize([...splitIds(current), tip]);
  if (next === current) return;
  const ids = splitIds(next);
  if (acknowledgedTips(ids) >= TIPS_OFFER_AFTER && !offerAnswered(ids))
    offerPending.add(accountId);
  writeRaw(accountId, next);
  announcePersonalSettingChange(seenTipsKey(accountId));
}

/**
 * Answers the turn-off question: `off` hides every tip for good, otherwise
 * the tips keep coming. Either way the question does not return.
 */
export function answerTipsOffer(accountId: string, off: boolean): void {
  offerPending.delete(accountId);
  const current = readRaw(accountId);
  const next = normalize([
    ...splitIds(current),
    ...(off ? [...FIRST_VISIT_TIPS, TIPS_OFF] : [TIPS_OFFER_ANSWERED]),
  ]);
  if (next === current) {
    window.dispatchEvent(new Event(CHANGE));
    return;
  }
  writeRaw(accountId, next);
  announcePersonalSettingChange(seenTipsKey(accountId));
}

function useOfferPending(accountId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => Boolean(accountId && offerPending.has(accountId)),
    () => false,
  );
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
    () =>
      accountId && (settled.has(accountId) || knownOnDevice(accountId))
        ? readRaw(accountId)
        : null,
    () => null,
  );
}

/**
 * Whether this device knew the seen tips when the person arrived on the
 * screen. A kept tab that becomes active again is a new visit.
 */
function useKnownOnArrival(known: boolean, tabActive: boolean): boolean {
  const [visit, setVisit] = useState({ tabActive, known });
  if (visit.tabActive !== tabActive) setVisit({ tabActive, known });
  return visit.tabActive === tabActive ? visit.known : known;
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
  const pending = useOfferPending(accountId);
  const known = useKnownOnArrival(seen !== null, tabActive);
  const seenIds = new Set(seen ? seen.split(',') : []);
  const tipsOff = seenIds.has(TIPS_OFF);
  const hint = useQuietHint(accountId, spaceId, [
    ...others,
    ...tips.map(
      ({ tip, eligible = true }): QuietHintCandidate => ({
        id: firstVisitHintId(tip),
        eligible: eligible && known && tabActive && !tourOpen,
        used: tipsOff || seenIds.has(tip),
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
  // The question takes the slot only when it is free on the visible screen.
  const offer =
    pending &&
    known &&
    tabActive &&
    !tourOpen &&
    activeId === null &&
    !offerAnswered([...seenIds]);
  const answerOffer = useCallback(
    (off: boolean) => {
      if (accountId) answerTipsOffer(accountId, off);
    },
    [accountId],
  );
  return {
    activeId,
    dismiss,
    tip,
    dismissTip,
    /** The turn-off question shows in the slot. */
    offer,
    answerOffer,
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
  return {
    shown: slot.tip === tip,
    dismiss: slot.dismissTip,
    offer: slot.offer,
    answerOffer: slot.answerOffer,
  };
}

/** Test seam: forget the session-only copies. */
export function resetSeenTipsForTests(): void {
  memory.clear();
  settled.clear();
  offerPending.clear();
  knownHere.clear();
}
