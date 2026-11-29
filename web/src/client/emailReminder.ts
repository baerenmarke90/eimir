/**
 * Reminds the person who joined on this device to confirm their address. Only
 * a device that joined asks the server, so nobody else pays for the request.
 * Stored locally: an account id and the time of the next reminder.
 */

const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

function key(accountId: string) {
  return `eimir-email-reminder-v1:${accountId}`;
}

export function rememberPendingEmail(accountId: string): void {
  try {
    localStorage.setItem(key(accountId), '0');
  } catch {
    // Without storage there is no reminder; the account settings still show it.
  }
}

export function forgetPendingEmail(accountId: string): void {
  try {
    localStorage.removeItem(key(accountId));
  } catch {
    // Nothing was stored.
  }
}

export function snoozeEmailReminder(accountId: string, now = Date.now()): void {
  try {
    localStorage.setItem(key(accountId), String(now + SNOOZE_MS));
  } catch {
    // It simply returns with the next visit.
  }
}

export function emailReminderDue(
  accountId: string | undefined,
  now = Date.now(),
): boolean {
  if (!accountId) return false;
  try {
    const value = localStorage.getItem(key(accountId));
    if (value === null) return false;
    const due = Number(value);
    return !Number.isFinite(due) || due <= now;
  } catch {
    return false;
  }
}
