import { useEffect, useState } from 'react';
import { dateInputValueToApiDate, localDateInputValue } from './dateInput';

/** The viewer's local day as a date-only value; follows midnight and focus. */
export function useLocalCalendarDay(): Date {
  const [value, setValue] = useState(localDateInputValue);
  useEffect(() => {
    let timer = 0;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setValue(localDateInputValue(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
    }
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return dateInputValueToApiDate(value);
}
