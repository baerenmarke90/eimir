# eimir.de Cloud-only rewrite: visual evidence

Built with `python tools/site/build_main_site.py` (a placeholder in place of the product preview) and
captured with Playwright in Chromium on 2026-12-04, reduced motion, from the branch head of this pull
request. Element captures of the changed sections; the sticky site header overlaps the top edge
because the captures are taken in place. No viewport (360, 390, 430, 1280 CSS px) has horizontal
overflow.

| Capture | Viewport | Theme | Page |
| --- | --- | --- | --- |
| `compact-360-light-access.webp` | 360 | Light | German |
| `compact-360-light-pro.webp` | 360 | Light | German |
| `compact-390-dark-pro.webp` | 390 | Dark | German |
| `compact-390-dark-pro-mark.webp` | 390 | Dark | German (garden highlight with the Pro mark) |
| `compact-390-dark-security.webp` | 390 | Dark | German |
| `compact-390-dark-faq.webp` | 390 | Dark | German, all answers open |
| `compact-430-light-en-access.webp` | 430 | Light | English |
| `expanded-1280-light-pro.webp` | 1280 | Light | German |
| `expanded-1280-light-access.webp` | 1280 | Light | German |
| `expanded-1280-dark-en-pro.webp` | 1280 | Dark | English |
| `expanded-1280-dark-en-faq.webp` | 1280 | Dark | English, all answers open |

The Google Play feature graphic is in `android/fastlane/metadata/android/<locale>/images/`.
