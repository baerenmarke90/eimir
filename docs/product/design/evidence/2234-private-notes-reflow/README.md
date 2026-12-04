# Private notes reflow at 400 percent zoom (#2234)

The nightly regression of `main` at `bf5545a` failed WCAG 1.4.10 on
`/more/private/notes` at 1280x1024 with 400 percent zoom (320 CSS px).
The page scrolled sideways by 4 CSS px (16 device px) in Light and Dark.

Cause: the Expanded top bar became a grid in #2546 and placed its actions at
the bar's end. On private pages the actions hold only the privacy pill. The
Compact rules hide it with an incomplete visually-hidden box that kept the
pill's horizontal padding, so the absolutely placed pill (24 CSS px wide) ran
past the shell. The fix gives both hide rules the complete `.sr-only` box.

Captured from the `product-reflow.spec.ts` mocks after scrolling the document
fully to the right. The hidden pill is invisible, so the pages look the same;
the measured scroll width shows the difference.

| File | Revision | `scrollWidth` / `clientWidth` |
| --- | --- | --- |
| `before-320-400pct-light.png` | `main` `bf5545a` | 1296 / 1280 |
| `before-320-400pct-dark.png` | `main` `bf5545a` | 1296 / 1280 in nightly run 47247985693 |
| `after-320-400pct-light.png` | this fix | 1280 / 1280 |
| `after-320-400pct-dark.png` | this fix | 1280 / 1280 |
