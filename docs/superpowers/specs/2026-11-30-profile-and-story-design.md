# Profile and story, told apart

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@20ed2f1a9`.

## Intent

The profile (Free) and the couple's story (Pro) had nearly the same head: both pictures, the time together, the date and the next anniversary. That repeated itself and gave the main reason for the story away.

## Decisions

- **The profile says who the two are:** pictures, names and since when. The time together and the countdown leave it. This refines the hero decision of `2026-11-29-profile-relationship-design.md`.
- **A card below the hero leads to the story.** Free: what is waiting, with the Pro mark and an empty ring. Pro: how near the next chapter is, with the ring the story shows. It stands only when two are connected.
- **One source:** card and story use the same landmarks (`useStoryLandmarks`). An own private date never takes the card. A count appears only when every date is read, so it never jumps to a nearer one. Without a shown time together there is no count, as in the story.
- **Nothing of the story is read** for Free or while the plan is unknown; nothing is blurred or hinted at.
- **The story without Pro** shows the two, three concrete benefits, one button and that their content stays theirs. The story with Pro is unchanged.

## Business, privacy, reuse

`docs/FREEMIUM-FEATURE-MATRIX.md` is unchanged and followed: the duration stays Free and is shown on Wir, the date stays Free in the profile, the story stays `relationship.passport`. Selling the duration itself was dropped because the matrix keeps it Free. Reuse: the story's landmarks, ring, entitlement read, `PartnerAvatarPair`, `ProMark`.
