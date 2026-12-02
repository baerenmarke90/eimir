// @vitest-environment jsdom
import { Share } from '@capacitor/share';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as config from './config';
import { canShare, shareInvitation } from './invitationShare';

vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));

const URL = 'https://eimir.example/auth/invitation#token=t';

describe('sharing an invitation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'share');
  });
  const web = (share: (data: ShareData) => Promise<void>) =>
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });

  it('is offered only where a system sheet exists', () => {
    const native = vi.spyOn(config, 'isCapacitorNativePlatform');
    native.mockReturnValue(false);
    expect(canShare()).toBe(false);
    web(async () => {});
    expect(canShare()).toBe(true);
    Reflect.deleteProperty(navigator, 'share');
    native.mockReturnValue(true);
    expect(canShare()).toBe(true);
  });

  it('uses the system sheet of the app', async () => {
    vi.spyOn(config, 'isCapacitorNativePlatform').mockReturnValue(true);
    const share = vi.mocked(Share.share).mockResolvedValue({});
    await shareInvitation(URL);
    expect(share).toHaveBeenCalledWith({ url: URL });
    share.mockRejectedValue(new Error('Share canceled'));
    await expect(shareInvitation(URL)).resolves.toBeUndefined();
    share.mockRejectedValue(new Error('No app can handle this'));
    await expect(shareInvitation(URL)).rejects.toThrow();
  });

  it('treats a closed browser sheet as no failure', async () => {
    vi.spyOn(config, 'isCapacitorNativePlatform').mockReturnValue(false);
    web(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await expect(shareInvitation(URL)).resolves.toBeUndefined();
    web(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    await expect(shareInvitation(URL)).rejects.toThrow();
  });
});
