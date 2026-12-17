---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/main.ts","src/style.css"]
---

# Practice page

- **Scope:** the whole app, one page (`index.html`, `src/main.ts`, `src/style.css`).
- **Mode:** Operate.
- **Audience and scene:** a learner at the piano or with a guitar. A tablet on the stand or a laptop further away, in an ordinary lit room.
- **Job:** read and play a piece, then get the next one with one press. Settings rarely change.
- **Constraints:** keep every setting, the address format and Back behaviour. No ABRSM branding. No playback claims.

## Direction contract

- **THESIS:** A plain tool that gets out of the way. The music is sized to the screen so a piece fits without scrolling
  whenever it stays readable. It refuses nothing about the category: the owner chose the familiar look on purpose.
- **OWN-WORLD:** White header and white sheet on light grey #f3f4f6, ink #111827, grey borders, one blue #2563eb used
  only for New piece, focus and switched-on states. System sans. One control height and one corner radius.
- **STORY:** The player sees the key and time, reads the music, and presses New piece. The level says in years what it
  means.
- **FIRST VIEWPORT:** Header row with name, level, key, time, bars, finger numbers and New piece on the right. Below it
  the key and time as the heading, an info icon that opens the level summary, and the Practice setup button. Then the
  sheet across the full width. On narrow screens New piece sits in a bar fixed to the bottom.
- **PAGES:** A piece that does not fit gets Previous page and Next page under the music. A tap on the music turns too.
- **SETUP SCREEN:** The first visit opens here. Three steps, as the owner asked: instrument, key and time, then level
  (with left hand for piano, or neck for guitar), then techniques with More options. The step names are buttons. Next or Start, Back and Start now stay at the bottom.
- **FORM:** The category standard, chosen by the owner over the dealt directions. seed:9d0087832fecb8da
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
