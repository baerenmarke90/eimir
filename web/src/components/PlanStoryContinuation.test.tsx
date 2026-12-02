// @vitest-environment jsdom
import '../i18n';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import { MEMORY_CREATE_ROUTE } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { i18n } from '../i18n';
import { PlanStoryContinuation } from './PlanStoryContinuation';
import { SubpageNavigation } from './SubpageNavigation';
import { TaskBackButton } from './TaskBackButton';

const plan: PlanDetail = {
  capabilities: { canComment: true, canDelete: true, canEdit: true },
  createdAt: new Date('2026-08-01T10:00:00Z'),
  createdBy: 'account-1',
  creator: { id: 'account-1', displayName: 'Lea' },
  description: 'Bring the picnic blanket.',
  experiencedOn: new Date('2026-09-14T00:00:00Z'),
  id: 'plan-1',
  placeId: null,
  plannedEnd: null,
  plannedOn: null,
  plannedStart: null,
  sourceWishId: null,
  spaceId: 'space-1',
  status: 'COMPLETED',
  title: 'Picnic in the park',
  updatedAt: new Date('2026-09-14T16:00:00Z'),
  version: 4,
};

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <output aria-label="location">{location.pathname}</output>
      <output aria-label="location state">
        {JSON.stringify(location.state ?? null)}
      </output>
    </>
  );
}

function renderContinuation(sharedAchievementEnabled = false) {
  return render(
    <MemoryRouter initialEntries={['/plan/plans/plan-1']}>
      <PlanStoryContinuation
        apis={{} as SharedPlanningApis}
        spaceId="space-1"
        accountId="account-1"
        apiBaseUrl="https://eimir.example"
        plan={plan}
        sharedAchievementEnabled={sharedAchievementEnabled}
      />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe('PlanStoryContinuation', () => {
  it('restores focus to the shared upper-left Back after dismissing completion', () => {
    render(
      <MemoryRouter initialEntries={['/plan/plans/plan-1']}>
        <main className="product-main">
          <SubpageNavigation>
            <div className="planning-page">
              <TaskBackButton>Return to Plans</TaskBackButton>
              <PlanStoryContinuation
                apis={{} as SharedPlanningApis}
                spaceId="space-1"
                plan={plan}
              />
            </div>
          </SubpageNavigation>
        </main>
      </MemoryRouter>,
    );
    const back = screen.getByRole('button', { name: 'Return to Plans' });
    expect(back.closest('.subpage-back-slot')).not.toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.planStory.later') }),
    );
    expect(document.activeElement).toBe(back);
  });
  it('renders exactly one team celebration when the Space module is enabled', () => {
    const view = renderContinuation(true);

    expect(
      screen.getAllByRole('heading', {
        name: i18n.t('m5s3.plan.sharedAchievementTitle'),
      }),
    ).toHaveLength(1);
    expect(
      view.container.querySelector('.shared-achievement-confirmation')
        ?.textContent,
    ).toContain(
      i18n.t('m5s3.plan.sharedAchievementBody', { title: plan.title }),
    );
    expect(
      screen.queryByRole('heading', {
        name: i18n.t('m5s3.plan.completedTitle'),
      }),
    ).toBeNull();

    view.rerender(
      <MemoryRouter initialEntries={['/plan/plans/plan-1']}>
        <PlanStoryContinuation
          apis={{} as SharedPlanningApis}
          spaceId="space-1"
          plan={plan}
          sharedAchievementEnabled
        />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByRole('heading', {
        name: i18n.t('m5s3.plan.sharedAchievementTitle'),
      }),
    ).toHaveLength(1);
  });

  it('hands Moment capture to the one moment editor without rendering a second editor', () => {
    renderContinuation();

    expect(screen.queryByLabelText(i18n.t('common.title'))).toBeNull();
    // One action: the kind (feeling, milestone or neither) is chosen in the editor.
    expect(
      screen.getAllByRole('button', {
        name: i18n.t('m5s3.planStory.momentAction'),
      }),
    ).toHaveLength(1);
    fireEvent.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.planStory.momentAction'),
      }),
    );
    expect(screen.getByLabelText('location').textContent).toBe(
      MEMORY_CREATE_ROUTE,
    );
    const state = JSON.parse(
      screen.getByLabelText('location state').textContent ?? 'null',
    ) as Record<string, unknown>;
    expect(state.sourcePlan).toEqual({
      id: 'plan-1',
      spaceId: 'space-1',
      accountId: 'account-1',
      instance: 'https://eimir.example',
    });
  });

  it('allows the optional continuation to be skipped after completion', () => {
    renderContinuation();

    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.planStory.later') }),
    );
    expect(
      screen.queryByRole('heading', {
        name: i18n.t('m5s3.plan.completedTitle'),
      }),
    ).toBeNull();
    expect(screen.getByLabelText('location').textContent).toBe(
      '/plan/plans/plan-1',
    );
  });

  it('closes a plan from a wish with the fulfilled wish and its path (#1790 F2)', () => {
    render(
      <MemoryRouter initialEntries={['/plan/plans/plan-1']}>
        <PlanStoryContinuation
          apis={{} as SharedPlanningApis}
          spaceId="space-1"
          plan={{ ...plan, sourceWishId: 'wish-1' }}
          sharedAchievementEnabled
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('heading', {
        name: i18n.t('wishJourney.fulfilledTitle'),
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        i18n.t('wishJourney.fulfilledBody', { title: plan.title }),
      ),
    ).toBeTruthy();
    const path = screen.getByRole('list', {
      name: i18n.t('wishJourney.pathLabel'),
    });
    expect(path.hasAttribute('data-advancing')).toBe(true);
    expect(path.querySelector('[aria-current="step"]')?.textContent).toBe(
      i18n.t('wishJourney.stages.experienced'),
    );
    // The existing continuation stays: capture a memory, or later.
    expect(
      screen.getByRole('button', {
        name: i18n.t('m5s3.planStory.momentAction'),
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: i18n.t('m5s3.planStory.later') }),
    ).toBeTruthy();
    expect(
      screen.queryByText(i18n.t('m5s3.plan.sharedAchievementTitle')),
    ).toBeNull();
  });
});
