# Google Play store listing

The store listing of `de.eimir.app` is versioned here, in the
[fastlane `supply`](https://docs.fastlane.tools/actions/supply/) directory layout that Play Console
uploads and `fastlane supply` both understand. eimir. Cloud is the only product the listing
offers ([Decision 0018](../../docs/decisions/0018-cloud-first-self-hosted-later.md)); its facts
match the public site (`site/index.html`, `site/en/index.html`), the
[Freemium matrix](../../docs/FREEMIUM-FEATURE-MATRIX.md) and the Cloud legal texts in `legal/`.

| File (per locale `de-DE`, `en-US`) | Play Console field | Limit |
| --- | --- | --- |
| `android/fastlane/metadata/android/<locale>/title.txt` | App name | 30 |
| `.../short_description.txt` | Short description | 80 |
| `.../full_description.txt` | Full description (`<b>` headings are allowed) | 4000 |
| `.../changelogs/default.txt` | Release notes of the next release | 500 |
| `.../images/featureGraphic.png` | Feature graphic, 1024 x 500 | - |
| `.../images/phoneScreenshots/NN_*.png` | Phone screenshots in this order, 1080 x 1920 | 8 |

`de-DE` is the default language of the listing; `en-US` is its translation. The text files are
localized product copy and therefore excluded from the engineering-language audit, like
`web/src/i18n/locales`.

## Rules for the copy

- Describe only what the app does on `main` today, each fact once. Pro features and the
  Free/Pro split follow the Freemium matrix; Self-Hosted is not mentioned.
- Subscription terms stay explicit: price per month and year, one subscription per shared space,
  automatic renewal, cancellation in Google Play, what remains after Pro ends. The Google Play
  purchase dialog's prices apply (Terms of use, section 12).
- Privacy statements must agree with the privacy policy (`legal/de/privacy-policy.md`) and the
  Data safety form: encrypted at rest and in transit, not end-to-end encrypted, no ads, no
  tracking or analytics libraries, a free data copy, in-app account deletion.
- No rankings, superlatives, price promotions or calls to action in the app name or the short
  description (Google Play metadata policy).

## Images

`capture.mjs` produces every image from the repository, using the Playwright of `web/e2e`:

```bash
cd web/e2e && npm ci && npx playwright install chromium && cd ../..
node android/store/capture.mjs feature --locale de-DE
node android/store/capture.mjs feature --locale en-US
node android/store/capture.mjs screens --locale de-DE
node android/store/capture.mjs screens --locale en-US
node android/store/check-listing.mjs
```

- The feature graphic uses the site's design tokens, fonts and the app icon with the localized
  tagline from `locales/<locale>.json`. It shows no app screen, so it does not age with the demo.
- The screenshots come from the public demo Space at `https://demo.eimir.de` (fictional data
  only, see `docs/DEMO-SPACE.md`), signed in as the persona Lea at a 360 x 640 CSS-pixel phone
  viewport. The demo banner, the tour offer and one-time hints are hidden because an installed app
  does not show them. The capture answers with the store locale, so en-US shows the English UI; the
  demo content itself stays German. Refresh them after the demo data or one of the shown screens
  changes materially.
- The committed set uses `--captions` (Product Owner, 2026-12-04). `07_garden.png` carries the same
  winter garden scene as the site's garden screen (see `docs/assets/site/SOURCES.md`); a fresh
  capture shows the plain demo garden, so repeat that composite after a refresh.
- `--captions` sets each screen below a short caption from `locales/<locale>.json` on the brand
  background. Without it the screenshots are plain app screens. Use one style for the whole set.
- `check-listing.mjs` verifies the text limits, the feature graphic size and the screenshot count
  and proportions. Run it before every upload.

## Updating the listing in Play Console

Only the Play Console owner publishes the listing. The labels below are those of the English Play
Console interface.

1. Play Console → app `eimir.` → **Grow users** → **Store presence** → **Store listings** →
   **Default store listing**.
2. Default language German (`de-DE`): paste `title.txt` into **App name**,
   `short_description.txt` into **Short description** and `full_description.txt` into
   **Full description**.
3. Under **Graphics**, upload `images/featureGraphic.png` as **Feature graphic** and the files of
   `images/phoneScreenshots/` in file-name order as **Phone screenshots**.
4. **Manage translations** → **Add your own translations** → English (United States) `en-US`,
   then repeat steps 2 and 3 with the `en-US` files.
5. **Save**, then **Publishing overview** → **Send changes for review**.
6. For each release, update `changelogs/default.txt` of both languages and paste them into the
   release's **Release notes**.
