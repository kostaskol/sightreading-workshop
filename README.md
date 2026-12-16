# Piano sight-reading

Makes short piano pieces for sight-reading practice. Each press of "New piece" writes a new one.

## Run

```bash
docker compose up --build -d
```

Open http://localhost:8080.

## Develop

```bash
npm install
npm run dev
npm test
```

## Levels

Levels follow the sight-reading parameters in the ABRSM Piano Practical Grades syllabus, 2025-2026.
The years of experience are estimates. ABRSM does not publish them.

Edit `src/grades.ts` to change what a level contains.

## How a piece is made

1. Four-bar phrases follow a form such as AABA. A repeated phrase reuses its first two bars.
2. Each phrase gets chords that lead to a half cadence or a full cadence.
3. The left hand plays the chords in a pattern that fits the level.
4. Each hand gets a position on the keyboard. The level sets how often it moves.
5. The right hand gets a melody inside its position. Strong beats use chord notes. Other notes move by step.

The page address holds the settings and the seed, so a link always opens the same piece.
