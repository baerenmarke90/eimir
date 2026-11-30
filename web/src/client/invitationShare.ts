import { Share } from '@capacitor/share';
import { isCapacitorNativePlatform } from './config';

/** The Android WebView has no Web Share; the app uses the system sheet itself. */
export function canShare(): boolean {
  return (
    isCapacitorNativePlatform() ||
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function')
  );
}

/** Rejects only when sharing failed; closing the system sheet is no failure. */
export async function shareInvitation(url: string): Promise<void> {
  try {
    if (isCapacitorNativePlatform()) await Share.share({ url });
    else await navigator.share({ url });
  } catch (error) {
    const { name, message } = error as Partial<Error>;
    const closed = name === 'AbortError' || /cancel/i.test(message ?? '');
    if (!closed) throw error;
  }
}
