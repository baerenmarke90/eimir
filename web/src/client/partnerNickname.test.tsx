// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import privateArea from '../i18n/locales/privateArea';
import { dashboardQueryKey } from './dashboardQueries';
import { PartnerNicknameProvider, usePartnerText } from './partnerNickname';

function Text({ partner }: { partner?: string }) {
  const partnerText = usePartnerText();
  return <p>{partnerText('privateArea.intro', { partner })}</p>;
}

function show({
  nickname = null,
  partner = { id: 'sam', displayName: 'Sam Example' },
}: {
  nickname?: string | null;
  partner?: { id: string; displayName: string } | null;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(dashboardQueryKey('space'), { space: { partner } });
  const getPartnerNickname = vi
    .fn()
    .mockResolvedValue({ partnerId: 'sam', nickname, version: 1 });
  return render(
    <QueryClientProvider client={queryClient}>
      <PartnerNicknameProvider
        profilesApi={{ getPartnerNickname } as unknown as ProfilesApi}
        spaceId="space"
        accountId="lea"
      >
        <Text />
      </PartnerNicknameProvider>
    </QueryClientProvider>,
  );
}

const named = (partner: string) =>
  privateArea.introNamed.replace('{{partner}}', partner);

afterEach(cleanup);

describe('usePartnerText', () => {
  it('names the partner by first name', () => {
    show();
    expect(screen.getByText(named('Sam'))).toBeTruthy();
  });

  it('prefers the nickname', async () => {
    show({ nickname: 'Sunny' });
    await waitFor(() => expect(screen.getByText(named('Sunny'))).toBeTruthy());
  });

  it('keeps the neutral text for someone alone', () => {
    show({ partner: null });
    expect(screen.getByText(privateArea.intro)).toBeTruthy();
  });

  it('uses a name the caller already knows, also without the provider', () => {
    render(<Text partner="Alex" />);
    expect(screen.getByText(named('Alex'))).toBeTruthy();
  });

  it('falls back to the neutral text while no name is known', () => {
    render(<Text />);
    expect(screen.getByText(privateArea.intro)).toBeTruthy();
  });
});
