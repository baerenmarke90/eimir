// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryPlanningRelationsApi } from '../api/generated/apis/MemoryPlanningRelationsApi';
import { StoryPlanningRelationsApi } from '../api/generated/apis/StoryPlanningRelationsApi';
import {
  linkDraftPlanningTargets,
  type StoryPlanningTarget,
} from './StoryPlanningLinks';

afterEach(() => {
  vi.restoreAllMocks();
});

const targets: StoryPlanningTarget[] = [
  { id: 'plan-1', title: 'Our next outing', kind: 'plans' },
  { id: 'wish-1', title: 'See the sea', kind: 'wishes' },
];

function spyAll() {
  const story = StoryPlanningRelationsApi.prototype;
  const memory = MemoryPlanningRelationsApi.prototype;
  return {
    heartMomentPlan: vi
      .spyOn(story, 'linkHeartMomentPlan')
      .mockResolvedValue(undefined),
    heartMomentWish: vi
      .spyOn(story, 'linkHeartMomentWish')
      .mockResolvedValue(undefined),
    milestonePlan: vi
      .spyOn(story, 'linkMilestonePlan')
      .mockResolvedValue(undefined),
    milestoneWish: vi
      .spyOn(story, 'linkMilestoneWish')
      .mockResolvedValue(undefined),
    memoryPlan: vi.spyOn(memory, 'linkMemoryPlan').mockResolvedValue(undefined),
    memoryWish: vi.spyOn(memory, 'linkMemoryWish').mockResolvedValue(undefined),
  };
}

function link(sourceKind: 'MEMORY' | 'HEART_MOMENT' | 'MILESTONE') {
  return linkDraftPlanningTargets({
    apiBaseUrl: 'http://api.example.test',
    accessToken: 'test-token',
    spaceId: 'space-1',
    contentId: 'moment-1',
    sourceKind,
    targets,
    isCurrent: () => true,
  });
}

describe('linkDraftPlanningTargets', () => {
  it('links the plans and wishes of a Heart Moment through its own relations', async () => {
    const spies = spyAll();
    await link('HEART_MOMENT');
    expect(spies.heartMomentPlan).toHaveBeenCalledWith({
      spaceId: 'space-1',
      heartMomentId: 'moment-1',
      targetId: 'plan-1',
    });
    expect(spies.heartMomentWish).toHaveBeenCalledWith({
      spaceId: 'space-1',
      heartMomentId: 'moment-1',
      targetId: 'wish-1',
    });
    expect(spies.heartMomentPlan).toHaveBeenCalledTimes(1);
    expect(spies.heartMomentWish).toHaveBeenCalledTimes(1);
    for (const other of [
      spies.milestonePlan,
      spies.milestoneWish,
      spies.memoryPlan,
      spies.memoryWish,
    ])
      expect(other).not.toHaveBeenCalled();
  });

  it('links the plans and wishes of a Milestone through its own relations', async () => {
    const spies = spyAll();
    await link('MILESTONE');
    expect(spies.milestonePlan).toHaveBeenCalledWith({
      spaceId: 'space-1',
      milestoneId: 'moment-1',
      targetId: 'plan-1',
    });
    expect(spies.milestoneWish).toHaveBeenCalledWith({
      spaceId: 'space-1',
      milestoneId: 'moment-1',
      targetId: 'wish-1',
    });
    expect(spies.milestonePlan).toHaveBeenCalledTimes(1);
    expect(spies.milestoneWish).toHaveBeenCalledTimes(1);
    for (const other of [
      spies.heartMomentPlan,
      spies.heartMomentWish,
      spies.memoryPlan,
      spies.memoryWish,
    ])
      expect(other).not.toHaveBeenCalled();
  });

  it('keeps linking a Memory through the Memory relations', async () => {
    const spies = spyAll();
    await link('MEMORY');
    expect(spies.memoryPlan).toHaveBeenCalledWith({
      spaceId: 'space-1',
      memoryId: 'moment-1',
      targetId: 'plan-1',
    });
    expect(spies.memoryWish).toHaveBeenCalledWith({
      spaceId: 'space-1',
      memoryId: 'moment-1',
      targetId: 'wish-1',
    });
    expect(spies.heartMomentWish).not.toHaveBeenCalled();
    expect(spies.milestoneWish).not.toHaveBeenCalled();
  });
});
