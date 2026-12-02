# Notes rework: visual evidence

Part 1, text formatting and checkboxes. Produced by `web/e2e/tests/shared-notes.spec.ts`
("formatted notes") against the real client with mocked API responses. Approved by the
Product Owner on 2026-12-01. Invented content only.

| Files | State |
| --- | --- |
| `note-format-{read,write}-{light,dark}.png` | 390 px, both themes |
| `note-format-{read,write}-{360,430}.png` | further Compact widths |
| `note-format-{read,write}-320.png` | 320 px with 200% text |
| `note-format-{read,write}-1280.png` | Expanded |

Part 2, paper colours, tags and the overview ("note board" in the same spec). Approved
by the Product Owner on 2026-12-01.

| Files | State |
| --- | --- |
| `note-board-{light,dark}.png` | Overview at 390 px, both themes |
| `note-board-tag-{light,dark}.png` | Filtered by a tag |
| `note-board-{read,write}-{light,dark}.png` | Reading and writing a coloured note |
| `note-board-{320,360,430,1280}-100.png` | Two columns, three on Expanded |
| `note-board-320-200.png` | One column at 200% text |

Part 3, the trash ("note trash" in the same spec). Approved by the Product Owner on
2026-12-01.

| Files | State |
| --- | --- |
| `note-trash-menu-{light,dark}.png` | The note's menu with the trash row |
| `note-trash-undo-{light,dark}.png` | Back on the overview with Undo |
| `note-trash-overview-menu-{light,dark}.png` | The overview's menu |
| `note-trash-{light,dark}.png` | The trash |
| `note-trash-{360,430,1280}-100.png`, `note-trash-320-200.png` | Further widths and 200% text |
| `note-trash-empty.png` | Empty trash |

Part 4, the private notes, from `web/e2e/tests/private-notes-format.spec.ts`. Approved by
the Product Owner on 2026-12-01.

| Files | State |
| --- | --- |
| `private-notes-{list,read,write}-{light,dark}.png` | 390 px, both themes |
| `private-notes-{read,write}-{320,360,430,1280}.png` | Further widths, 320 px with 200% text |
