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
- **Job:** read and play a piece, then get the next one with one press. Change one setting without leaving the music.
- **Constraints:** keep every setting, the address format and Back behaviour. No ABRSM branding. No playback claims.
- **Problems this fixes, from the owner:** slow settings changes, a heavy setup, a busy practice screen, no character.

## Direction contract

- **THESIS:** One colored band with round controls, then music on a plain white sheet. No boxes around boxes. It refuses the setup wizard: settings change beside the title.
- **OWN-WORLD:** Pale blue #d5e4f3 for piano, pale green #dde8cb for guitar, each with one deep button color. Libre Franklin, heavy title. A white sheet with 36px top corners. Pills for switches and New piece, circles for the metronome and the microphone, 12px corners elsewhere. Blue #2563eb is only for a note to play.
- **STORY:** The player sees the title, reads the music, presses New piece. To change something, they press that word at the top. To change instrument or mode, they go to the home page, then through the settings to Start.
- **FIRST VIEWPORT:** Row one: a round house button, then metronome and Listen to me in the middle, then New piece. Row two: the title, then lists for level, key, time and length, and All settings. The music fills the rest. Listening options open at the top of the sheet. On a phone, New piece stays fixed at the bottom of the screen.
- **FORM:** The slim toolbar and unboxed music of Sight Reading Factory, at the owner's request, over the cover colors they kept. It replaces the printed-cover label. seed:9e6a7b8577216477
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
