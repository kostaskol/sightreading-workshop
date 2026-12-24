# Sight-reading

Makes short pieces for sight-reading practice on piano or guitar, or with your voice. Each press of "New piece" writes a
new one. A second mode teaches scales on piano and guitar.

The app opens on the home page. Choose the instrument and the mode, check the settings, then press Start. The settings
start from your last choices. The house button returns to the home page.
A link to a piece or a scale goes straight to the music.

## Run

```bash
docker compose up --build -d
```

Open http://localhost:8080.

The microphone works only on `localhost` or `https`. To use it on a tablet, open the published site:
https://kostaskol.github.io/sightreading-workshop/. Each push to `main` publishes it. This needs one setting in the
repository, once: Settings, Pages, Source: "GitHub Actions".

## Develop

```bash
npm install
npm run dev
npm test
```

To develop in Docker instead, run this and open http://localhost:5173. The page reloads when you save a file.

```bash
docker compose --profile dev up -d dev
```

## Levels

Piano levels follow the sight-reading parameters in the ABRSM Piano Practical Grades syllabus, 2025-2026.
Guitar levels follow the table in the ABRSM Guitar syllabus from 2019. That table starts at Grade 1, so the guitar
Initial level is our own.
Grade 1 differs from ABRSM in one way: while one hand has the tune, the other sometimes holds a note.
The years of experience are estimates. ABRSM does not publish them.

The top bar has lists for the level, key, time signature and length. A change there starts a new piece. "All settings"
opens the full list, with techniques and fingering.

Open "More options" for every technique. A level is a starting point. You can select any rhythm, chord or
left-hand pattern, and set how often the hands move. A piece uses only the techniques you select.

If you change what a level brings, the app calls it your mix. A new level keeps your mix, and each instrument has its
own. "Reset" goes back to the standard level.

A piece that is too long for the screen scrolls. It has no pages. While you play, the music moves up by itself and
always shows the next line. The left and right arrow keys, Page Up and Page Down also scroll it by whole lines, so most
page-turn pedals do too.

The tempo counts the beat that clicks: a dotted quarter note in 6/8, 9/8 and 12/8, and an eighth note in 3/8. In every
other time signature, it counts quarter notes. If a new piece has another time signature, the notes keep their speed.

### Piano

"Left hand" changes the whole left-hand part:

- Simple accompaniment: each section uses one of the selected patterns.
- Bach-style melody: the left hand has its own tune. It moves while the right hand holds. In a few
  pieces it echoes one bar of the right hand.
- Full chords: whole chords with pauses between them, each close to the one before it.
  The left hand covers an octave. Higher levels add offbeat rhythms and new shapes of the same chord.
  From Grade 7, a hand that covers an octave also gets four-note chords.

A new level keeps this choice.

Finger numbers appear only where they help: at the start, where the thumb passes and where the hand jumps. Between them,
use the next finger for the next key. The app works out the fingers from the notes. Other fingerings can work too.

### Guitar

Guitar music uses one staff. The small 8 under the clef means that the notes sound an octave lower than written.
"Highest position" sets how far up the neck the hand goes. A Roman numeral shows the position each time the hand
moves. The number under it is the finger: 0 is an open string and 1 is the index finger.

Notes that sound together always have a string each and fit under one hand.
The app does not write tablature, harmonics, slurs or barre chords.

### Both

#### Listen to me

Press the microphone button above the music, then Start, and play with the line. This is "Play along" (below).

To go at your own pace, choose "At my pace" in the strip above the music. The app waits for the blue notes and
goes on when you play them. Notes turn green if you get them right the first time, and red if you play another note
first. The music scrolls by itself. Start over shows after your first note.

The button at the end of the strip names the input, such as "Microphone". Press it to choose another input, such as
a MIDI keyboard. Problems with the input, such as a blocked microphone, show under the strip and turn it red.

- It works on piano and guitar, for single notes and for notes that sound together. Both hands on piano count as one
  step when their notes start together.
- You can play the notes of a chord together or one after another. The app waits until it has heard all of them.
- It checks the pitch and the octave. It does not check the hand, the string or the finger, and it checks the
  rhythm only in "Play along" (below).
- It cannot check a note on its own when the note sits on an overtone of a lower note of the same step, such as
  its octave or the fifth above that. That note passes with the lower one, and a wrong note there passes too.
- A note that still rings from the last 3 seconds passes in a chord without being played again.
- A step that you play again while all its notes still ring passes when only part of it sounds.
- It is least sure about the lowest notes and about notes faster than about 4 a second.
- If the app does not go on, let the notes fade and play the step again.
- Opening All settings turns listening off.
- Pick your microphone or audio interface in the list above the music. Steady room noise, such as a fan, is
  measured and ignored. On guitar, use a clean sound, without distortion.
- Browsers allow the microphone only on `localhost` or `https` addresses.
- To use a MIDI keyboard, choose "MIDI keyboard" in the same list. The app then reads the keys and not the sound,
  so every note is exact. The keys of a chord must go down within 80 ms of each other. Chrome, Edge and Firefox
  support MIDI. Safari does not.
- The sound stays in the browser. It is not recorded or sent.

The screen stays on while the music shows, if the browser allows it. Browsers allow it only on `localhost` or `https`.

#### Endless practice

To keep playing without touching the app, turn on "Endless" in the strip above the music. A new piece or scale
appears 4 seconds after the result of the last one shows, which leaves time to read it. With "In time", you then have
8 seconds to look at the new music before the count-in. Press Start to begin sooner. Close the result to stay on the
music. Turn "Endless" off to stop.

#### Play along

Play along is "In time", the default in the strip above the music. Press Start. After one bar of clicks
a line moves through the music at the tempo of the metronome menu, and the music goes on whether you play or not.

- Notes on time turn green. Notes that are early or late turn amber, with a small triangle above them that points
  left for early and right for late. Wrong notes and notes left out turn red, with a small cross above them.
- The note you just played shows beside the level meter, in the same colors. The score shows under the music at the
  end.
- A note counts for the step whose time is nearest. On time means within 120 ms up to Grade 2, 90 ms up to Grade 5
  and 70 ms after that, and never more than about a third of the time to the next or the last note.
- A note that comes so late that it is nearer to the next step counts for that step, so a note left out does not
  hold up the rest.
- It checks when notes start, not how long you hold them.
- The clicks stop after the count-in, unless the metronome is on. A microphone can hear the clicks, so use
  headphones or an audio interface when the metronome is on.
- "Calibrate", in the input window, measures how late your input hears notes: play any note on
  each click, starting whenever you like. The first two notes do not count. The result is kept for each input.
  Without it, the app uses the delay that the browser reports.
- If most of your right notes are early or late by about the same amount, the app offers to calibrate once. It does
  not stop the music.
- Changing the tempo stops the line. Press Start again.

[pitchy](https://github.com/ianprime0509/pitchy) and [fft.js](https://github.com/indutny/fft.js) do the sound analysis.
`src/ear.ts` finds the notes that you play, also while other notes still ring. `src/follow.ts` compares them with the
music, and `src/along.ts` adds when they were played. `src/playhead.ts` draws the line.

#### Techniques

With many techniques selected, a very short piece may not have room for all of them, for example 8 bars of 3/8. The
info icon beside the title names the ones that are missing.
The level still sets how busy the music is.

Edit `src/grades.ts` to change what a level contains.

## Scales

Choose an instrument, one or more scales, and one or more start notes. The scales are major, natural, harmonic and
melodic minor, major and minor pentatonic, and blues. "Next scale" goes through your choices in order.

C♯ and D♭ are separate start notes, because their key signatures differ. So are the other notes with two names. A note
turns grey when your scales have no key signature for it, such as G♯ major, which would need eight sharps.

Each scale goes up and down in even eighth notes, with a finger for each note. Melodic minor comes down as natural
minor. The metronome and "Listen to me" work as they do for a piece.

- **Guitar:** choose from five shapes. Each shape covers five frets and all six strings, and starts on its lowest note.
  Major scales use the shapes of their relative minor, so C major and A minor have the same five. Shapes use frets 1
  to 16 and no open strings.
- **Piano:** two octaves, for the right hand, the left hand or both. With both hands, the left hand plays an octave
  lower. The other hand rests when you choose one.
- Major and minor piano scales use the standard fingering. Pentatonic and blues scales have no single standard, so
  that fingering is our own.
- "Listen to me" checks the pitch, not the string or the fret. It cannot tell that you left the shape if the note is
  right.
- With both hands, a microphone cannot check the right hand on its own, because it plays an octave above the left. A
  MIDI keyboard checks both.

`src/scales.ts` holds the scales, the shapes and the fingerings.

## Voice (solfège)

Choose "Voice" on the home page to sing at sight. Voice has no Scales mode. Each piece is one tune in the
treble clef, between C4 and F5. Sing it in the octave that suits your voice.

Piano chords keep you in tune. The level sets how often you hear them. To change that, choose "Piano chords" in All
settings. A new level keeps your choice.

| Level | Widest jump | Chords |
|---|---|---|
| Initial | None, steps only | On every beat |
| Grade 1 | A third | On every beat |
| Grades 2 and 3 | A fourth | On every beat |
| Grades 4 and 5 | A fifth | At the start of each bar, and when the chord changes |
| Grades 6 to 8 | An octave | At the start of each bar, and when the chord changes |

To hear the chords, press the metronome, or press "Listen to me" and then Start. The count-in plays the chords IV,
V and I, which set the key, and then your first note alone. It takes two bars when a bar has fewer than four clicks.
The metronome stops at the end of the piece, also after "Listen to me". The levels are
our own, not from an exam syllabus. The piano sound is made in the browser, without recordings.

"Listen to me" works as it does for piano and guitar, with these differences:

- It accepts a note in any octave, and shows the name of your note without the octave.
- It gives you 120 ms around the beat at every level, because a voice slides into its notes.
- Repeat a note with a clear consonant, such as "do do". Without a break, two equal notes count as one.
- "At my pace" plays only the three chords and your first note, because there is no beat to follow.
- Use headphones. Without them, the browser tries to remove the chords from the microphone, but some can get through.
- It needs a microphone. A MIDI keyboard is not in the list.

`src/voice.ts` hears the voice, `src/backing.ts` chooses the chords, and `src/piano.ts` plays them.

## How a piece is made

1. Each piece gets its own plan. Phrases have 2 to 6 bars. Some end on a long note, and others run on.
2. Patterns almost never repeat. In each tune, a bar with three or more notes gets a rhythm that the piece has not used.
   Phrases also start with different rhythms. If a long piece runs out of rhythms, the notes take a new
   shape.
3. A standard level uses only a few of its techniques in one piece: one at Grade 2, seven at Grade 8. It also limits
   beats with fast notes: about one in 8 bars at Grade 3, six at Grade 8. Your own mix uses all its techniques and has
   no such limit.
4. Each phrase gets chords that lead to its ending. The last phrase ends on the key note.
5. The left hand plays the chords in one of the chosen patterns, plays full chords, or gets its own melody.
6. Each hand gets a position on the keyboard or the neck and moves as often as you choose.
   Up to Grade 4, only one hand moves at a time.
7. The right hand, or the guitar, gets a melody inside its position. Each phrase has a high or a low point. Strong beats
   use chord notes. Other notes move by step. The two hands avoid seconds, sevenths and ninths with each other.
   From Grade 3, repeated notes slowly disappear.
8. If a chosen technique is missing, the app writes the piece again, up to 40 times. After that, it tries 20 more times
   and puts the missing techniques in on purpose.

The page address holds the settings and the seed, so a link always opens the same piece.
