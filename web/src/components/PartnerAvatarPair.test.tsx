import '../i18n';
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import relationshipComponents from '../i18n/locales/relationshipComponents';
import {
  resetStagesForTests,
  StageContext,
  stagePhase,
  useStage,
} from '../motion/stage';
import { PartnerAvatarPair, SingleAvatar } from './PartnerAvatarPair';

function Opening({ children }: { children: React.ReactNode }) {
  // No duration: the opening is considered at once and ends.
  const ref = useStage<HTMLDivElement>('test.avatar-stage', {
    duration: 0,
  });
  return (
    <StageContext.Provider value="test.avatar-stage">
      <div ref={ref}>{children}</div>
    </StageContext.Provider>
  );
}

describe('PartnerAvatarPair', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders both primary and secondary avatars with initials when images are missing', () => {
    render(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp Meier' }}
        secondaryPerson={{ displayName: 'Lea Schmidt' }}
        size="medium"
        status="active"
      />,
    );

    const expectedLabel = relationshipComponents.partnerAvatarConnected
      .replace('{{user}}', 'Philipp Meier')
      .replace('{{partner}}', 'Lea Schmidt');
    const group = screen.getByLabelText(expectedLabel);
    expect(group).toBeDefined();
    expect(screen.getByText('PM')).toBeDefined();
    expect(screen.getByText('LS')).toBeDefined();
    expect(group.className).toContain('status-active');
    expect(group.className).toContain('partner-avatar-pair-medium');
  });

  it('renders images when imageUrl is provided', () => {
    render(
      <PartnerAvatarPair
        primaryPerson={{
          displayName: 'Philipp',
          imageUrl: '/photos/philipp.jpg',
        }}
        secondaryPerson={{ displayName: 'Lea', imageUrl: '/photos/lea.jpg' }}
        size="large"
      />,
    );

    const images = screen.getAllByRole('img');
    expect(images).toHaveLength(2);
    expect(images[0].getAttribute('src')).toBe('/photos/philipp.jpg');
    expect(images[1].getAttribute('src')).toBe('/photos/lea.jpg');
  });

  it('shows the online pip only for active presence', () => {
    const { rerender } = render(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp' }}
        secondaryPerson={{ displayName: 'Lea' }}
        status="active"
      />,
    );
    expect(document.querySelector('.partner-presence-pip')).not.toBeNull();

    rerender(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp' }}
        secondaryPerson={{ displayName: 'Lea' }}
        status="recent"
      />,
    );
    expect(document.querySelector('.partner-presence-pip')).toBeNull();
  });

  it('attaches quiet presence state to the secondary partner avatar', () => {
    const activeCopy =
      relationshipComponents.couplePresencePartnerActive.replace(
        '{{name}}',
        'Lea',
      );
    const recentCopy =
      relationshipComponents.couplePresencePartnerRecent.replace(
        '{{name}}',
        'Lea',
      );
    const { rerender } = render(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp' }}
        secondaryPerson={{ displayName: 'Lea' }}
        status="active"
        statusLabel={activeCopy}
      />,
    );

    expect(
      screen.getByLabelText(
        relationshipComponents.partnerAvatarConnected
          .replace('{{user}}', 'Philipp')
          .replace('{{partner}}', 'Lea') + `. ${activeCopy}`,
      ),
    ).toBeDefined();
    expect(
      document.querySelector('.partner-presence-avatar-state.status-active'),
    ).not.toBeNull();
    expect(document.querySelector('.partner-presence-badge')).toBeNull();

    rerender(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp' }}
        secondaryPerson={{ displayName: 'Lea' }}
        status="recent"
        statusLabel={recentCopy}
      />,
    );

    expect(
      document.querySelector('.partner-presence-avatar-state.status-recent'),
    ).not.toBeNull();
    expect(document.querySelector('.partner-presence-pip')).toBeNull();
  });

  it('renders waiting state with invite button when secondaryPerson is null', () => {
    const handleInvite = vi.fn();
    render(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Philipp' }}
        secondaryPerson={null}
        status="waiting"
        onInviteClick={handleInvite}
      />,
    );

    const expectedLabel = relationshipComponents.partnerAvatarWaiting.replace(
      '{{user}}',
      'Philipp',
    );
    const group = screen.getByLabelText(expectedLabel);
    expect(group).toBeDefined();

    const inviteButton = screen.getByRole('button', {
      name: relationshipComponents.partnerAvatarInvite,
    });
    expect(inviteButton).toBeDefined();
    expect(inviteButton.className).toContain('partner-avatar-waiting');

    fireEvent.click(inviteButton);
    expect(handleInvite).toHaveBeenCalledTimes(1);
  });

  it('keeps the initials until the photo has loaded, then fades it in', () => {
    render(
      <PartnerAvatarPair
        primaryPerson={{
          displayName: 'Philipp Meier',
          imageUrl: '/photos/philipp.jpg',
        }}
        secondaryPerson={null}
      />,
    );

    const img = screen.getByRole('img');
    expect(img.className).not.toContain('is-loaded');
    expect(screen.getByText('PM')).toBeDefined();

    fireEvent.load(img);

    expect(img.className).toContain('is-loaded');
  });

  it('holds the Wir opening while its photo decodes and never fades it outside the opening (#2147)', () => {
    resetStagesForTests();
    render(
      <Opening>
        <PartnerAvatarPair
          primaryPerson={{
            displayName: 'Philipp Meier',
            imageUrl: '/photos/philipp-stage.jpg',
          }}
          secondaryPerson={null}
        />
      </Opening>,
    );
    expect(stagePhase('test.avatar-stage')).toBe('ended');
    const img = screen.getByRole('img');
    fireEvent.load(img);
    expect(img.className).toContain('is-loaded');
    // After the opening the photo is simply there.
    expect(img.getAttribute('data-motion-media')).toBe('instant');
  });

  it('shows a photo it already showed at once when the avatar remounts', () => {
    const person = {
      displayName: 'Philipp Meier',
      imageUrl: '/photos/philipp-remount.jpg',
    };
    const first = render(
      <PartnerAvatarPair primaryPerson={person} secondaryPerson={null} />,
    );
    fireEvent.load(screen.getByRole('img'));
    first.unmount();

    // The slot becomes a button once its action is known, which remounts it.
    render(
      <PartnerAvatarPair
        primaryPerson={person}
        secondaryPerson={null}
        primaryAction={{ onActivate: () => {}, label: 'Dein Tag' }}
      />,
    );
    expect(screen.getByRole('img').className).toContain('is-loaded');
  });

  it('falls back to initials if an image fails to load', () => {
    render(
      <PartnerAvatarPair
        primaryPerson={{
          displayName: 'Philipp Meier',
          imageUrl: '/broken.jpg',
        }}
        secondaryPerson={null}
      />,
    );

    const img = screen.getByRole('img');
    fireEvent.error(img);

    expect(screen.getByText('PM')).toBeDefined();
  });

  it('splits the pair into one tap target per person when the own avatar has a task', () => {
    const openOwn = vi.fn();
    const openPartner = vi.fn();
    render(
      <PartnerAvatarPair
        primaryPerson={{ displayName: 'Lea' }}
        secondaryPerson={{ displayName: 'Alex' }}
        size="hero"
        primaryAction={{
          onActivate: openOwn,
          label: 'Own day',
          expanded: false,
        }}
        primaryAdornment={<span data-testid="own-badge" />}
        secondaryAdornment={<span data-testid="partner-badge" />}
        onActivate={openPartner}
        actionLabel="Partner actions"
        actionHasPopup="dialog"
      />,
    );

    const own = screen.getByRole('button', { name: 'Own day' });
    const partner = screen.getByRole('button', { name: 'Partner actions' });
    expect(own.getAttribute('aria-expanded')).toBe('false');
    expect(partner.getAttribute('aria-haspopup')).toBe('dialog');
    expect(own.contains(screen.getByTestId('own-badge'))).toBe(true);
    expect(partner.contains(screen.getByTestId('partner-badge'))).toBe(true);

    fireEvent.click(own);
    expect(openOwn).toHaveBeenCalledTimes(1);
    expect(openPartner).not.toHaveBeenCalled();
    fireEvent.click(partner);
    expect(openPartner).toHaveBeenCalledTimes(1);
  });

  it('shows a new photo after an earlier one could not be loaded', () => {
    const { container, rerender } = render(
      <SingleAvatar
        person={{ displayName: 'Lea', imageUrl: 'blob:old' }}
        size="large"
      />,
    );
    fireEvent.error(container.querySelector('img') as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    rerender(
      <SingleAvatar
        person={{ displayName: 'Lea', imageUrl: 'blob:new' }}
        size="large"
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'blob:new',
    );
  });
});
