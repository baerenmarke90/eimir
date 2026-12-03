# Evidence: memory-world textures under the production CSP (#2283)

Before = `main` at `2c8974f4b`; after = this branch. Both are the preview build
(`vite.preview.config.ts`) served with the `Content-Security-Policy` header of
`web/nginx.conf`, headless Chromium at 390 px, DPR 2, on 2026-12-03.

| World | Before: CSP violations in the console | After |
| --- | --- | --- |
| Jar, star chart, scratch ticket, Mochi | several hundred `Loading the image 'data:image/svg+xml…' violates … img-src` per world | none |

[`scratch-before-after.jpg`](scratch-before-after.jpg): the scratch ticket
before (left: no guilloche rosette or bands, and the heart's unmasked glow shows
as a pink patch) and after (right: the printed security pattern as designed).
The paper grains of the jar, post, booth, scratch, album and star chart and the
story timeline's thread are subtle; they are blocked the same way before and
load after.
