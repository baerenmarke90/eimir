/** The garden's device clock: time of day and the couple's calendar day. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  type GardenDaytime,
  gardenDaytime,
  localCalendarDay,
  themedDaytime,
} from '../client/gardenAmbience';

function dayKey(now: Date): string {
  return localCalendarDay(now).toISOString().slice(0, 10);
}

/*
 * The resolved app theme. `data-theme` on the root always holds the resolved
 * value, so an explicit dark choice and a dark system appearance both read as
 * dark here.
 */
function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  return () => observer.disconnect();
}

function darkThemeNow(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

/**
 * Re-reads the clock every minute and when the page becomes visible again.
 * The time of day follows the dark theme (`themedDaytime`).
 */
export function useGardenClock(): { daytime: GardenDaytime; day: Date } {
  const [now, setNow] = useState(() => {
    const date = new Date();
    return { daytime: gardenDaytime(date), day: dayKey(date) };
  });
  useEffect(() => {
    const update = () => {
      const date = new Date();
      const next = { daytime: gardenDaytime(date), day: dayKey(date) };
      setNow((current) =>
        current.daytime === next.daytime && current.day === next.day
          ? current
          : next,
      );
    };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const dark = useSyncExternalStore(subscribeTheme, darkThemeNow, () => false);
  const day = useMemo(() => new Date(`${now.day}T00:00:00Z`), [now.day]);
  return { daytime: themedDaytime(now.daytime, dark), day };
}
