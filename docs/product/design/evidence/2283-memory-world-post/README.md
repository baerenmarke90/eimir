# Evidence: painted post ("Post", #2283)

Before = `main` at `3dc5729e4`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled (3.5 s).

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px, before and after, Light and Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px (centre half), Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: door opened, letter taken out, card read, letter filed in the shoebox, next letter with the flag up |

What to look for:

- The mailbox is worn teal enamel with a domed roof, brass slot lip, rivets
  and a door with brass hinges, lit from the top left like the window light
  in the desk painting behind it. The shoebox is kraft card with a lid
  leaning behind it.
- The "POST" plate and the "Gelesen" label are unchanged and still drawn from
  the translations; the letters and the card are unchanged.
- Opening the door shows the dark inside of the box, not the painted door
  again; the lip lifts and the flag raises and flutters as before.
- Dark dims the mailbox, the flag and the shoebox with the room; the label
  keeps its own colours.

Behaviour (open the door, take a letter, read it, file it, next letter) is
unchanged: the world's geometry, controls and motion are the same, only its
drawn layers are painted. It was walked through in the preview (see
`flow.jpg`, no page errors) and is covered by the existing post unit tests
and memory-world browser specs.
