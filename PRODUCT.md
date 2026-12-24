# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner, plus a few people they know who are learning piano or guitar, possibly at other levels. They sit with the
instrument. The screen is a tablet on the music stand or a laptop or monitor further away. Both hands are busy
while they play.

## Product Purpose

Practise sight-reading and the feeling of where the hands are on the keyboard or the neck. The app writes a new short
piece on every press of one button, without end. A session is many quick pieces: play once, go straight to the next.
Settings rarely change within a session. Success is that the player reads a piece with no friction and is on the next
one at once.

A second mode, Scales, teaches the notes and fingers of scales. It is kept apart from sight-reading, because learning a
scale is a different task from reading new music.

## Positioning

Every sight-reading piece is planned from hand positions first and written to the published sight-reading limits of an
ABRSM grade.

## Operating Context

- Read at arm's length (tablet) or further (laptop, monitor). The sheet music is what the player looks at.
- The only frequent action is asking for a new piece, often with one quick tap between pieces.

## Capabilities and Constraints

- Instruments: piano, guitar and voice. Guitar has one staff, neck positions and fretting fingers, and no tablature.
  Voice (solfège) sings one tune over piano chords that keep the singer in tune. It has no Scales mode.
- Settings: instrument, level (Initial to Grade 8), one or more keys, one or more time signatures, 8 to 32 bars,
  finger numbers on or off. With several keys or times selected, each new piece picks one of each at random.
- Each level shows an estimate of years of experience and a plain summary. The estimates are ours, not from ABRSM.
- Each visit without a link to music opens the home page: instrument, then Sight-reading or Scales. A mode always opens
  its settings first, filled in with the last choices. Start shows the music.
- A house button on the music and settings screens opens the home page. The instrument and the mode change only there.
  The lists in the top bar change the level, keys, time signatures and length, or the scales and start notes. A change
  there starts new music at once.
- All settings opens one page with every choice. The app keeps the last choices for each instrument, and for Scales.
- Scales has its own settings page: scales, start notes, guitar shapes or piano hands, and fingering. Seven
  scales, up and down. The music screen is the same as for sight-reading.
- Long pieces are one continuous scroll, never pages. The music moves up by itself during play, so that the next line
  always shows. The arrow keys or a pedal scroll by whole lines.
- A changed level is the player's own mix. It survives a new level, and each instrument keeps its own.
- The app can listen through a microphone, an audio interface or a MIDI keyboard. Voice has only "At my pace". The main
  mode is Play along: after a count-in, a line moves at the tempo and the app marks each note right, early, late
  or missed. "At my pace" instead waits for the notes of each step and does not check rhythm. The sound never
  leaves the browser.
- While the app listens, endless practice can bring the next piece or scale a few seconds after the last one ends, with no
  press. In time, the player gets 8 seconds to look at the new music before the count-in.
- The screen stays on while the music shows.
- The address holds the settings and the piece, so Back, reload and shared links work.
- Client-side only, served as static files from Docker or GitHub Pages. The notation is drawn by abcjs.
- A metronome clicks on each beat, louder on beat 1. Its first bar is a count-in, and each new piece or Start over
  counts in again. Voice has two bars of count-in when a bar has fewer than four clicks. Each level has a starting
  tempo, which is our estimate, not from ABRSM. The player can change it.
  A tempo slider, a number box with − and + buttons, and a Moving line switch are in a small menu beside the
  metronome, at the top.
  The line moves through the music with the clicks, in grey, so that blue keeps one meaning: a note to play. A tempo
  change counts in again, so the line keeps time. The count-in shows as a large number over the music.
- The metronome and the piano chords for voice are the only sounds. No playback of the tune, accounts or saved history.
- Not affiliated with ABRSM. Do not use its branding.

## Brand Commitments

- One calm color for each instrument (pale blue for piano, pale green for guitar, pale violet for voice) behind the
  title and controls. The music sits on a white sheet with round top corners. Main controls are round. The owner asked
  for fewer rectangles and for ideas from Sight Reading Factory on 2026-12-23. Do not copy its logo, colors or icons.
- Controls stay the familiar ones from good everyday web tools.
- The names "Piano sight-reading" and "Guitar sight-reading" are plain descriptions.

## Product Principles

1. The music comes first. Controls never compete with it.
2. The next piece is always one press away.
3. Say levels in concrete terms a learner can check against themself.
4. Show where the hand goes only when it moves.

## Accessibility & Inclusion

Not yet decided beyond keyboard use, visible focus, readable contrast and large touch targets.
