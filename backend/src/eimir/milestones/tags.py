"""Milestone authored tags retain their parent's privacy and legacy keys."""

from eimir.core.context_tags import ContextTag as MilestoneTag
from eimir.core.context_tags import ContextTags as MilestoneTags
from eimir.core.context_tags import unique_tags as unique_tags

__all__ = ["MilestoneTag", "MilestoneTags", "unique_tags"]
