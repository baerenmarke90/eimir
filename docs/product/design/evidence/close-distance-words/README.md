# Evidence: close distance bands in words

Product Owner decision of 2026-12-05: when both partners share their precise
location, the distance between them shows no number. The `CLOSE` bands are put
into words (`partnerLocation.distanceNear`, `distanceFewSteps`,
`distanceShortWalk`), as the range bands already are.

Captured on 2026-12-05 by the browser test
`both sharing precisely: a close band in words without a number` in
`web/e2e/tests/partner-distance-wir.spec.ts`. The API is mocked with the
fictional story fixture (Lea and Alex); the band is 300 m to 1 km. The German
locale is shown.

| File | State |
| --- | --- |
| `390-light-few-steps.png` | Wir at 390 CSS px, Light: the line reads as words, without a number |
| `390-dark-few-steps.png` | The same state in Dark |

The same test asserts that the line and its accessible name contain no digit,
that the page has no horizontal overflow, and that the map opened from the line
shows the same words without a kilometre value.

Not covered here: the native Android WebView on a device.
