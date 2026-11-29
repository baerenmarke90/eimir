# Plan: one invitation link or code

Design: `docs/superpowers/specs/2026-11-29-partner-invitation-design.md`. Each step test-first.

1. Migration and models: `invitations.code_token_hash`, `account_email_claims`.
2. Invitations: code, replace on create, revoke others on accept, resolve, limits.
3. Join, noted address, confirm, decline, resend, signup proof with a noted address.
4. Deletion, portability, demo and retention registrations; API schema and generated client.
5. Web receiver: fragment link, code entry, invitation card, signed-in confirm, confirm page, account settings, reminder.
6. Sender sheet (after the profile branch is on `main`): code, share plugin.
7. Docs (SECURITY, USER-FLOWS, master specification), evidence, browser journeys, review, PR.
