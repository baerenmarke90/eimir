# Garden sounds (cozy rework)

All sounds are real recordings from [Freesound](https://freesound.org) under
**Creative Commons 0 (CC0 1.0, public domain dedication)**: commercial use,
modification and redistribution in this source-available repository need no
permission or attribution. Authors are credited here anyway. Pixabay (the
`game-asset-pipeline` default) was not used: its download path needs an
installed Chrome that this machine does not have, and CC0 is also the cleaner
licence for files committed to a public repository.

Selection: two to four search phrasings per sound, short dry close recordings,
no items marked as synthesized or AI-generated, two or three variants for
everything that repeats (digging, drops, rustles, chirps, quacks, taps).

## Processing

`game-asset-pipeline/scripts/process_sfx.py` with
[`web/scripts/garden-art/sfx-spec.json`](../../../../../web/scripts/garden-art/sfx-spec.json):
cut from `start`, leading silence below -50 dBFS trimmed (not for loops), at
most `max` seconds with a fade-out, mono 44.1 kHz, peak-normalised per sound
(UI -11 to -15 dBFS, actions -6 to -10, ambience beds -17 to -19), MP3 64 kb/s.
Ambience beds loop with a 1.5 s cross-fade in the player, so no seam is heard.

Raw downloads used: 4,824,285 bytes. Runtime files: 776,511 bytes
(84 % smaller), 38 files, lazy-loaded with the garden only.

## Sources

| Runtime file | Title | Author | Freesound ID | Licence | Raw bytes | Runtime bytes |
| --- | --- | --- | --- | --- | ---: | ---: |
| `amb-day.mp3` | Bayerwald Wiesn - Bavaria Meadow | myLoop | [857809](https://freesound.org/s/857809/) | CC0 1.0 | 603,744 | 192,513 |
| `amb-night.mp3` | Kingston NY late summer midnight crickets - some mic and freeway noise from middle.wav | samwd | [402734](https://freesound.org/s/402734/) | CC0 1.0 | 907,531 | 192,513 |
| `amb-rain.mp3` | rain light on ground and leaves closeup not so amazing.flac | kyles | [451151](https://freesound.org/s/451151/) | CC0 1.0 | 491,712 | 128,565 |
| `chime-find.mp3` | wind chimes - single 04.wav | Anthousai | [398496](https://freesound.org/s/398496/) | CC0 1.0 | 94,176 | 21,358 |
| `chime-ui.mp3` | Message Received | Okello2020 | [851185](https://freesound.org/s/851185/) | CC0 1.0 | 40,865 | 8,611 |
| `chirp-1.mp3` | Single Bird Chirp 2 | alegemaate | [233254](https://freesound.org/s/233254/) | CC0 1.0 | 24,526 | 7,357 |
| `chirp-2.mp3` | Single Bird Chirp | alegemaate | [233255](https://freesound.org/s/233255/) | CC0 1.0 | 9,811 | 2,550 |
| `grass-hop.mp3` | Rustling Grass | alegemaate | [364712](https://freesound.org/s/364712/) | CC0 1.0 | 170,341 | 5,267 |
| `grow-1.mp3` | Kalimba.wav | PanPiper5 | [659909](https://freesound.org/s/659909/) | CC0 1.0 | 63,447 | 13,417 |
| `grow-2.mp3` | Kalimba C1 | dvdfu | [536551](https://freesound.org/s/536551/) | CC0 1.0 | 59,380 | 13,417 |
| `knock.mp3` | Knock on Door/Wood | Knocking 3 Times on Wood.mp3 | sukondi | [553297](https://freesound.org/s/553297/) | CC0 1.0 | 38,927 | 5,267 |
| `leaves-1.mp3` | LeavesRustling.mp3 | SierraHWills | [368453](https://freesound.org/s/368453/) | CC0 1.0 | 165,288 | 10,074 |
| `leaves-2.mp3` | LeavesRustlingFast07 | falcospizaetus | [489941](https://freesound.org/s/489941/) | CC0 1.0 | 12,630 | 2,968 |
| `owl.mp3` | owl_hooting_000102_0145S3 002-070 000-002 068-074.wav | Gerent | [558396](https://freesound.org/s/558396/) | CC0 1.0 | 83,136 | 16,134 |
| `page-1.mp3` | Page Turn 04 | LilMati | [397551](https://freesound.org/s/397551/) | CC0 1.0 | 23,432 | 6,939 |
| `page-2.mp3` | page turn.mp3 | tlabrant | [394790](https://freesound.org/s/394790/) | CC0 1.0 | 32,563 | 8,611 |
| `paper-1.mp3` | rustling paper.wav | keweldog | [181774](https://freesound.org/s/181774/) | CC0 1.0 | 112,606 | 8,611 |
| `paper-2.mp3` | Rustling Paper | HarpyHarpHarp | [449127](https://freesound.org/s/449127/) | CC0 1.0 | 156,392 | 5,267 |
| `plant-dig-1.mp3` | Digging Into Soft Soil with Small Trowell.wav | dhallcomposer | [696531](https://freesound.org/s/696531/) | CC0 1.0 | 354,000 | 6,521 |
| `plant-dig-2.mp3` | Digging Into Soft Soil with Small Trowell.wav | dhallcomposer | [696531](https://freesound.org/s/696531/) | CC0 1.0 | 354,000 | 6,103 |
| `plant-dig-3.mp3` | Digging Into Soft Soil with Small Trowell.wav | dhallcomposer | [696531](https://freesound.org/s/696531/) | CC0 1.0 | 354,000 | 6,521 |
| `plop-1.mp3` | OWI_Plop Sound.wav | Xenluo | [352672](https://freesound.org/s/352672/) | CC0 1.0 | 76,704 | 2,968 |
| `plop-2.mp3` | poop plop.mp3 | Kiyoshiakira | [436396](https://freesound.org/s/436396/) | CC0 1.0 | 34,654 | 5,267 |
| `quack-1.mp3` | Duck quacking.mp3 | DigPro120 | [558858](https://freesound.org/s/558858/) | CC0 1.0 | 47,388 | 6,103 |
| `quack-2.mp3` | Ducks Quacking To Each Other | OwennewO | [719115](https://freesound.org/s/719115/) | CC0 1.0 | 30,432 | 5,058 |
| `seed-drop.mp3` | Seeds.wav | PanPiper5 | [542752](https://freesound.org/s/542752/) | CC0 1.0 | 8,592 | 2,550 |
| `sparkle-1.mp3` | Item Sparkle | Mr._Fritz_ | [545238](https://freesound.org/s/545238/) | CC0 1.0 | 11,832 | 3,804 |
| `sparkle-2.mp3` | Sparkling Star 01.wav | LilMati | [462095](https://freesound.org/s/462095/) | CC0 1.0 | 67,100 | 12,581 |
| `swish.mp3` | UI Hover Micro Swish | Qvantor | [878248](https://freesound.org/s/878248/) | CC0 1.0 | 7,968 | 1,714 |
| `tap-soft.mp3` | Low Click 1 | CJspellsfish | [669468](https://freesound.org/s/669468/) | CC0 1.0 | 17,351 | 1,714 |
| `tap-wood.mp3` | Wooden Tap | AidanSounds | [704935](https://freesound.org/s/704935/) | CC0 1.0 | 42,480 | 2,550 |
| `water-drops-1.mp3` | TWO_tones_Water_Drops_clean.wav | Spring_Tide | [259499](https://freesound.org/s/259499/) | CC0 1.0 | 119,808 | 4,222 |
| `water-drops-2.mp3` | DropsMetalRecipient-Denoised.wav | raynald | [503764](https://freesound.org/s/503764/) | CC0 1.0 | 31,056 | 6,103 |
| `water-pour.mp3` | Watering with a Watering Can.mp3 | Bricklover | [532890](https://freesound.org/s/532890/) | CC0 1.0 | 256,506 | 18,224 |
| `whoosh.mp3` | StuffedCreatureFur6 | Huglex | [843665](https://freesound.org/s/843665/) | CC0 1.0 | 12,834 | 3,804 |
| `wind-gust.mp3` | a gentle breeze, wind 2 | mario1298 | [181251](https://freesound.org/s/181251/) | CC0 1.0 | 582,816 | 21,358 |
| `wings-1.mp3` | Flapping wings of a bird | Raclure | [405552](https://freesound.org/s/405552/) | CC0 1.0 | 18,577 | 5,267 |
| `wings-2.mp3` | wings2.wav | Godowan | [240469](https://freesound.org/s/240469/) | CC0 1.0 | 13,680 | 4,640 |

## Playback (`web/src/garden-world/sound.ts`)

- One shared player; audio unlocks on the first tap (silent buffer for iOS) and
  decodes every cue ahead of play when sound is switched on.
- Each cue picks one of its variants at random with slight pitch jitter;
  per-cue rate limit and a global limit of 8 voices.
- Ambience bed per time of day (meadow birds by day, crickets at night, soft
  rain on rainy days), cross-faded on change.
- Everything suspends while the page is hidden and resumes on return.
- Sound stays **off by default** (existing Product Owner decision); the new
  sound row in the garden's header menu (⋮) and the switch in the garden book
  turn it on; the choice keeps syncing across the person's devices. (The
  painted sound pebble was retired on 2026-12-03: controls stay real app
  components.)

## New versus reused

All 38 runtime files are new; the earlier synthesized oscillator tones were
removed. Reused across cues: `leaves-*` (rustle, snail, hedgehog, squirrel),
`grass-hop` (rabbit, deer), `whoosh` (messengers, deer), `chime-find`
(unlock, celebration). No music track yet (Product Owner: ambience only).
