"""Owner-only app-icon selection for an Account in one Space."""

from enum import StrEnum
from uuid import UUID

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin


class AppIconId(StrEnum):
    ORIGINAL = "original"
    SUNSET = "sunset"
    SAGE = "sage"
    DAYLIGHT = "daylight"
    LAVENDER = "lavender"
    SAND = "sand"
    MIDNIGHT = "midnight"
    PEARL = "pearl"
    DARK = "dark"
    MONOCHROME = "monochrome"
    MINIMAL = "minimal"


class WirDesignId(StrEnum):
    CONNECTED = "connected"
    WARM = "warm"
    SHARED_ALBUM = "shared_album"
    MODERN = "modern"
    CLASSIC = "classic"
    QUIET_TOGETHER = "quiet_together"
    HOME_ROOMS = "home_rooms"
    SHARED_RHYTHM = "shared_rhythm"


class PersonColoursId(StrEnum):
    """A fixed pair: the owner's own colour first, then the partner's colour.

    The pair is a purely personal view setting. It is never shared with the
    partner, so the two people can see each other in different colours.
    """

    ROSE_BLUE = "rose_blue"
    BLUE_ROSE = "blue_rose"
    ROSE_DEEPROSE = "rose_deeprose"
    DEEPROSE_ROSE = "deeprose_rose"
    BLUE_DEEPBLUE = "blue_deepblue"
    DEEPBLUE_BLUE = "deepblue_blue"
    MOSS_ROSE = "moss_rose"
    MOSS_BLUE = "moss_blue"


class MemoryWorldId(StrEnum):
    """A personal presentation of the rediscovered memories in Momente (#2283).

    A world only changes how the memories the couple already sees are shown:
    the rediscovery selection and, for the Momentwolke, the loaded diary. It is
    a personal view setting that is never shared with the partner.
    """

    STORY = "story"
    STACK = "stack"
    CRATE = "crate"
    CLOUD = "cloud"
    BOOTH = "booth"
    FRIDGE = "fridge"
    ALBUM = "album"
    SCRATCH = "scratch"
    MOCHI = "mochi"
    STARS = "stars"
    POST = "post"
    JAR = "jar"


class WirReelStyleId(StrEnum):
    """A personal presentation of the Wir reels: new-for-you notices and waiting games (#2345).

    A style only changes how the same items are shown; the items, their order
    and their read state are identical. It is never shared with the partner.
    """

    CIRCLES = "circles"
    TILES = "tiles"
    CHIPS = "chips"


class DiaryBackgroundId(StrEnum):
    """A personal page behind the Album diary in Momente.

    A background only changes what the same entries lie on. It is a personal
    view setting that is never shared with the partner.
    """

    PAPER = "paper"
    PLAIN = "plain"
    FLOWERS = "flowers"
    LINEN = "linen"
    KRAFT = "kraft"
    PAIR = "pair"
    EVENING = "evening"
    SEASONS = "seasons"


# Product Owner decision 2026-11-14: "connected" is the default composition and,
# like "warm", Free. Every other design requires ``theme.bespoke_packs``.
DEFAULT_WIR_DESIGN = WirDesignId.CONNECTED
FREE_WIR_DESIGNS = frozenset({WirDesignId.CONNECTED, WirDesignId.WARM})

# #2283: the Story presentation is the default and, like the Stapel world, Free.
# Every other memory world requires ``theme.bespoke_packs``.
DEFAULT_MEMORY_WORLD = MemoryWorldId.STORY
FREE_MEMORY_WORLDS = frozenset({MemoryWorldId.STORY, MemoryWorldId.STACK})

# #2345 (Product Owner decision 2026-11-28): circles are the default and the only
# Free reel style; tiles and chips require ``theme.bespoke_packs``.
DEFAULT_WIR_REEL_STYLE = WirReelStyleId.CIRCLES
FREE_WIR_REEL_STYLES = frozenset({WirReelStyleId.CIRCLES})

# Product Owner decision 2026-11-29: paper is the default and, like the flat plain
# page, Free. Every other diary background requires ``theme.bespoke_packs``.
DEFAULT_DIARY_BACKGROUND = DiaryBackgroundId.PAPER
FREE_DIARY_BACKGROUNDS = frozenset({DiaryBackgroundId.PAPER, DiaryBackgroundId.PLAIN})


class AppIconPreference(IdMixin, TimestampMixin, VersionMixin, Base):
    """Personal system metadata; partners do not share the selected icon."""

    __tablename__ = "app_icon_preferences"
    __table_args__ = (UniqueConstraint("account_id", "space_id"),)

    account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    icon_id: Mapped[str] = mapped_column(String(24), nullable=False)
    wir_design: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=DEFAULT_WIR_DESIGN.value,
        server_default=DEFAULT_WIR_DESIGN.value,
    )
    # NULL means "automatic": the clients keep the shared-list look of #1808.
    person_colours: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # NULL follows the palette of the selected app design.
    wir_design_palette: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # NULL means the default Story presentation.
    memory_world: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # NULL means the default circles.
    wir_reel_style: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # NULL means the default paper.
    diary_background: Mapped[str | None] = mapped_column(String(24), nullable=True)

    @property
    def effective_wir_design(self) -> WirDesignId:
        """Resolve a retired selection from an older installation or database."""
        if self.wir_design in {"handwriting", "together_index"}:
            return DEFAULT_WIR_DESIGN
        return WirDesignId(self.wir_design)

    @property
    def effective_palette(self) -> WirDesignId | None:
        palette = self.wir_design_palette
        if palette is not None and palette in WirDesignId:
            return WirDesignId(palette)
        return None

    @property
    def effective_memory_world(self) -> MemoryWorldId:
        """Resolve no choice, or a world unknown to this installation, to the default."""
        world = self.memory_world
        if world is not None and world in MemoryWorldId:
            return MemoryWorldId(world)
        return DEFAULT_MEMORY_WORLD

    @property
    def effective_wir_reel_style(self) -> WirReelStyleId:
        """Resolve no choice, or a style unknown to this installation, to circles."""
        style = self.wir_reel_style
        if style is not None and style in WirReelStyleId:
            return WirReelStyleId(style)
        return DEFAULT_WIR_REEL_STYLE

    @property
    def effective_diary_background(self) -> DiaryBackgroundId:
        """Resolve no choice, or a background unknown to this installation, to paper."""
        background = self.diary_background
        if background is not None and background in DiaryBackgroundId:
            return DiaryBackgroundId(background)
        return DEFAULT_DIARY_BACKGROUND
