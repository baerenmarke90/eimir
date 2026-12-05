# One invitation link or code, joined in one step

Status: approved by the Product Owner on 2026-11-29 from a clickable preview (look, variant "interwoven"). Baseline: `main@bb10db5c5`; reviewed: identity entry, invitation panel, first-Space gate, sign-in methods.

## Intent

The invitation link was already copyable, but accepting it was long: a new Cloud person without Google needed a second, mailed link before joining, and a signed-in person had to sign in again. One link or one code must be enough to join.

## Decided by the Product Owner

- One invitation carries a link and a 10-character code, valid 7 days, once. A new one replaces the old.
- A new Cloud Account joins with Google, or with name and address **at once**. The address is confirmed afterwards; until then it is only noted.
- No passkey-only and no link-only Account. A passkey is added later in the account settings.
- While alone, the profile shows a direct invite button; only revoking stays in the menu.

## Goals

- Joining needs no second link, also on the code path. A signed-in person joins with one tap, never automatically.
- The inviting person's name is shown before joining.

## Non-goals

Merging Accounts, joining without an Account, new sign-in methods, changes to Self-Hosted registration.

## Security contract

- **Code:** 10 Crockford characters (50 bits). The code becomes a bearer token through a keyed HMAC whose key is not in the database; only that token's SHA-256 is stored. Only the anonymous resolve call accepts a code; all other calls take the 256-bit token. So there is one place to guess, limited per network.
- **Link:** the token moves to the fragment. Old query links work until they expire.
- **Resolve** consumes nothing and answers the inviter's display name only. Unknown, expired, revoked, used and full all answer alike.
- **Join** (`POST /invitations/join`, Cloud only) creates only a new Account and Membership, atomically, and requires the current terms and open registration. It never signs into an existing Account and never looks up whether the address has one.
- **Noted address** (`account_email_claims`): no sign-in, recovery, uniqueness or administration authority. It becomes the Account's verified address only when the mailbox owner explicitly confirms it on a page naming the Account and its partner. "Not me" removes it. Allowlisted ServerAdmin addresses cannot be attached this way.
- **Sign-in with a noted address:** a signup proof asks the mailbox owner which of the named Accounts is theirs, or creates a separate one. Clients that do not send `emailClaims` keep the old behaviour. This matters when somebody joins in the browser and installs the app later.
- **Accept** is limited per Account. Accepting revokes every other open invitation of the Space.
- Names and addresses never reach logs; codes and tokens travel in request bodies only.

Residual risks, accepted: whoever intercepts link or code can join first, and the Space cannot be reused afterwards. Losing the device before confirming, without a passkey, loses the Account.

## Approaches

1. **Join now, confirm later (picked).** One step; needs the noted address.
2. **Mailed proof first.** Every Account has a proven address, but two links.
3. **Invitation by mail, proving the mailbox.** One link, but the sender must know and type the address.

## Mobile Interaction Contract

- **Template:** identity entry (`login-card`) and `ShortTaskSheet`; tokens and components reused, no new pattern.
- **Focal point:** who invites. **Primary action:** join.
- **Compact/Expanded:** one card; Expanded only centres it. Keyboard never covers the field.
- **States:** loading (card), invalid (one text, code entry or sign-in), offline and server error (`ProblemState` with retry; the token stays), success (Wir).
- **Motion:** existing entry motion; reduced motion as there. Haptic `success` after joining.
- **Accessibility:** labelled fields, errors as alerts, focus to the heading or first invalid field.
- **Privacy:** the preview shows the inviter's name and nothing of the Space.

## Business, reuse, operations

No change of tier: invitations stay Free/Core and identical. Self-Hosted keeps local registration with the invitation and gains name, code and one-tap accept. Sharing in the app uses the official `@capacitor/share` (MIT, OS share sheet, no service); a custom plugin would duplicate it. Migration is additive; a server key rotation invalidates open codes, not links.
