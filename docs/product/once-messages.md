# One-time partner messages

Product Owner decision: 2026-11-06. Create the optional **Only for you** experience
as eimir. Pro, with discreet Push, building on the separate HeartMoment voice-note
workstream without changing its durable content lifecycle.

## Delivery and parallel integration

Baseline inspected: `origin/main` at `c5e15a4c29eb60adaec5a1d39f574fdc9b8c4d25`.
The separate `feat/heart-voice-notes` worktree owns audio capture/import/player,
audio media validation and durable HeartMoment binding. This slice owns a new
temporary message domain, consent, recipient claim, expiry and neutral notification.
Integration baseline: `origin/main` at `e98202bff3aefe33c46724fa0ad7b5e2ac6f6e1c`
and voice PR #1671 at `83e074ed7`. The terms-of-use changes leave Wir composition
unchanged. Reuse the committed capture/player components through a local File
boundary; never attach temporary data to a HeartMoment or duplicate its recorder.
Migration 0115 follows the voice migration 0114. The PR remains stacked on #1671
until that dependency is merged.

## Mobile Interaction Contract

R4 Today plus R1 capture/task continuity and R5 consent govern this slice. Reuse
QuickCreateMenu, PageHeader, TaskBackButton, the leave guard, ProMark, native file
selection, existing voice components, semantic tokens and canonical notification
navigation. A dedicated reading/composing page is necessary for sensitive media.

- Human goal: deliberately leave a fleeting text, photo or voice message for the
  current partner, who chooses when to open it. No reciprocation or read receipt.
- Entry: existing plus, with a quiet Pro mark; no fifth destination. A sealed,
  content-free incoming signal appears on Wir only while a message is available.
  It is compact support after relationship context and before the ordinary focal
  keepsake, without displacing existing Vibe, gestures, quote, upcoming, recaps or
  other configured modules. It disappears on claim, expiry, discard or withdrawal.
- Consent: both partners explicitly enable reception. Device keys are created
  only by that action, and only in the eimir. app (see "App-only reception"). Declining has no partner notification or reminder. Turning
  reception off removes pending temporary messages; explain that consequence.
- Composer: recipient, optional text, optional photo or voice attachment, explicit
  one-time/24-hour lifetime and Senden. No title/date/emotion, auto-keyboard, durable
  save/conversion or automatic sending. The single primary action is send.
- Before opening: sender and a sealed envelope; explain single-view loss on close
  and that copies cannot be fully prevented. Only explicit Einmal öffnen claims content;
  routing, notification taps, polling and previews never do. Discard is deliberate.
- Content stays only in the active viewer's memory, never React Query, offline
  cache, browser storage, URL, activity, search, recaps or portable archives. Clear
  on close, route/unmount, account/Space change, pagehide or background visibility.
- Loading/error/offline remain distinct; no queued offline send. A failed send
  preserves the draft; idempotency reconciles uncertain sends. A claim is tied to
  an in-memory attempt token so transport retry cannot open a second view. A
  different attempt/device never receives already claimed content. A successful
  decrypt acknowledges destruction; a failed/dead client loses its claim at the
  five-minute ceiling. Closing clears local bytes and revokes object URLs.
- Confirmed send shows a persistent result, withdrawal and return action. Withdrawal
  cannot recall content already received or copied. Pending work and
  dirty exits use the shared guard; account changes invalidate late completions.
- 320/360/390/430 px and 200% text: one column, wrapping labels, at least 44 CSS px
  targets, keyboard-safe actions. Expanded keeps the same bounded reading flow.
- Feedback uses existing fast/standard roles for send/open; reduced motion retains
  all information. No timer animation, confetti or pressure-inducing streak.
- Generated reference: [Compact composition](design/references/once-messages/compact-reference.png).
  It represents real Wir identity, gesture, focal keepsake, next Plan and four-root
  navigation, plus composer and sealed reader. Dates/glyphs are illustrative;
  production retains the actual shell. No durable-copy switch is authorized.
- Acceptance: open → compose/select/record → send → confirmed result → return;
  recipient sealed entry → deliberate claim → view/play → close → unavailable.
  Cover Light/Dark, Compact/Expanded, narrow reflow, reduced motion, failed/offline
  send, double open, expired/withdrawn content, changed recipient and draft safety.

## Privacy, cryptography and lifecycle

Classify content TEMPORARY_SHARED. This is not a HeartMoment visibility flag.
Reuse standard JWE through maintained `jose` in the browser (MIT, no provider,
Cloud/Self-Hosted identical) and Web Crypto RSA-OAEP-256/A256GCM. Private device keys
are non-extractable CryptoKeys in account/Space-scoped IndexedDB; only public keys
reach the server. Existing server-known Push preview keys cannot protect messages.
The server stores a bounded opaque envelope, not plaintext or ordinary Attachment
records. Limit media to 4 MiB and audio to 180 seconds; normalize photos locally
to metadata-free JPEG, at most 1600 pixels. Bound opaque envelopes below 8 MiB,
live Space storage to 64 MiB and new sends to 12 per sender/hour. Content format, photo metadata removal, decoder and audio limits are
enforced in the client; opaque envelope shape, algorithms, recipient key set and
byte budgets are enforced on the server. No bespoke cryptographic primitive.

This scoped encrypted transport does not implement the general MX migration,
recovery, device verification or forward secrecy. Do not market an independently
audited E2EE guarantee. Authentication/TLS and the server's public-key directory
remain trust assumptions; existing key changes invalidate stale sends. No recovery
or migration of pending messages to a new device. The app blocks screenshots, but
external copies (a second camera) are not preventable. Deleted device keys can make
pending envelopes unreadable.

## App-only reception (#683, PO 2026-11-19)

Once messages are received and opened only in the eimir. app, where the window
carries `FLAG_SECURE` (no screenshots, screen recording or Recents preview; see
`docs/CAPACITOR-ANDROID-FOUNDATION.md`). The server enforces it: enabling reception
(registering a device key) and opening a message need a device session whose
declared sign-in platform is `android` (`ONCE_APP_REQUIRED`, 403). Opening checks
absence first, so a browser learns nothing the inbox does not show, and refuses
before any claim, so the message is not used up. This is a policy boundary, not a
device attestation: a person who forges the platform through the API gains what a
second camera already gives. Every app sign-in path declares `android`; an app
session from before this rule is asked to sign in once more.

A browser keeps the sealed inbox and incoming signal (sender and expiry only),
discard, withdrawal, turning reception off and sending once its person consented in
the app; it shows that opening happens in the app instead of the open action. Push
and in-app notices stay neutral, so a browser notice leads to that state. The
24-hour lifetime is unchanged: a recipient who opens nothing in the app lets the
message expire. Revision 0165 reset every receiving registration once, because
browser and app registrations could not be told apart; each person turns reception
on again in the app, and pending ciphertext for the removed keys was deleted.
Cloud and Self-Hosted behave identically; a Self-Hosted operator needs an eimir.
app build for their server.

Use current Membership identities, active accounts, bilateral consent and atomic
Space/message locks for send/claim/withdrawal. A reception version prevents stale
requests from re-enabling consent after a newer revocation. Rejoining cannot revive old content.
Unopened messages expire after 24 hours. Claim leases last at most five minutes;
acknowledgement destroys the envelope. Replays retain only bounded idempotency
metadata until expiry. Cleanup removes message, derived notification and delivery
state without retaining a read-receipt history. Jobs/events contain references only.
Official database dumps exclude temporary message and receiving-device rows,
so restore cannot replay pending messages. External infrastructure snapshots may
contain opaque envelopes until their normal backup retention expires.
No export/import of temporary payloads or device private keys. Ordinary permanent
media and voice notes retain their existing portability and downgrade guarantees.

## Push and attention

One reference-only Outbox event in the send transaction, one recipient Notification,
existing PushDelivery/provider pipeline, inherited partner-message channel choices,
Quiet Hours and active-device consent. Current recipient/source/expiry are checked
at projection, delivery and tap. No email, reminder, digest, foreground banner,
content excerpt, title, photo, audio, filename or decrypted rich native preview.
Legacy Android registrations receive the existing neutral wake and open the
Center. FCM clients below preview v5 negotiate an encrypted reference containing no
sender, source title, content or media. Since preview v5 (#2372, Product Owner
2026-11-29) the encrypted Android notice names its kind and its sender (the
recipient's own nickname for them when set), and never a title, content, media or
target. Android's lock-screen setting decides whether a locked screen shows it. UnifiedPush, Web Push and APNs use their
existing opaque-reference contracts where negotiated. After authentication the
tap opens the sealed page while the message is available. The reader's separate
explicit action consumes the message. Retries cannot duplicate unread work.

## Business / Freemium Model Consistency

Business/freemium impact reviewed: new Space-level `partner.once_messages`
capability, Premium creation in Cloud and Self-Hosted under the PO decision above.
One Pro grant covers both partners. Consent, key removal, receipt, pending reads,
discard and withdrawal are never paywalled. Downgrade stops new sending; an existing
message keeps its originally chosen one-time lifetime, independently of billing.
The intentional ephemeral contract is not deletion caused by a downgrade. Update
the authoritative matrix before introducing runtime gating. Bounded bytes/TTL and
existing notification transports limit managed cost; no per-message purchases.

## Reuse-before-build and cross-cutting review

Reviewed W3C Web Crypto, JOSE/JWE and the existing server `joserfc` Push preview
implementation. Use browser `jose` rather than hand-written encryption/framing;
server preview encryption alone is unsuitable because the server owns that key.
Sources: https://www.w3.org/TR/webcrypto/ and
https://github.com/panva/jose/blob/main/docs/jwe/general/encrypt/classes/GeneralEncrypt.md.
No external messaging/storage provider, account, fee or infrastructure UI is added.
The small domain-specific claim/consent lifecycle has no suitable generic app API.

Cross-cutting acceptance includes cross-Space/account/device authorization, stale
membership and consent races, two-device claim races, idempotent send, bounded
uploads/storage, ciphertext-only events/logs, no durable projections/export,
expiry/cleanup/restore, non-destructive downgrade, localized labels and errors,
keyboard/focus/reflow/reduced motion and existing session credential rotation.
Device microphone and Push delivery reuse their existing platform contracts;
physical-device evidence must not be inferred from mocked browser tests.
