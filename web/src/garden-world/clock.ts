/** The garden's device clock: time of day and the couple's calendar day. */
import { useEffect, useMemo, useState } from 'react';
import {
  type GardenDaytime,
  gardenDaytime,
  localCalendarDay,
} from '../client/gardenAmbience';

function dayKey(now: Date): string {
  return localCalendarDay(now).toISOString().slice(0, 10);
}

/** Re-reads the clock every minute and when the page becomes visible again. */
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
  const day = useMemo(() => new Date(`${now.day}T00:00:00Z`), [now.day]);
  return { daytime: now.daytime, day };
}
