# Baize

Rubber contract bridge for one human at South and three robots. The auction, the play, and the rubber score follow the laws summarized in [docs/RULES.md](docs/RULES.md).

The deployed table is at https://mikezhang09-code.github.io/baize/ .

```bash
npm install
npm test
npm run dev
npm run build
```

`npm test` runs the engine suite (deal, auction, play, rubber scoring, and robot legality). `npm run dev` opens the table.

## Measuring the robots

`npm run bench` plays a seeded team match between two versions of the robots. Each board is played at two tables with the teams swapping seats, and it is scored as duplicate in IMPs, so the luck of the cards cancels out. The report gives IMPs per board with a 95% margin, and splits the swing into boards where both tables reached the same contract (the play) and boards where they did not (mostly the auction).

```bash
npm run bench -- --boards 8000                               # baseline against itself: always 0
npm run bench -- --b play:smartDiscard=false --boards 8000   # switch off one card-play rule
npm run bench -- --b play:ruffInShortHand=false --seed 2 --verbose
```

A team is `baseline` or `play:` followed by rule switches from `PLAY_RULES` in `src/engine/ai/playCard.ts`. `--json` prints the summary as JSON. A change to the robots should show a gain larger than its margin before it is kept. Robots choose cards from a `PlayerView` (`src/engine/play.ts`), which holds only the hands the player to act may see, so no team can look at a closed hand.

## How a deal feels

The cloth, the compass, and the bidding grid follow the layout players already know from a club table and from sites such as [Bridge Base Online](https://news.bridgebase.com/tools-to-learn-practice-and-teach-bridge/) and [Funbridge](https://funbridge.com/faq/how-to-play). Pass is green, double is red, and redouble is blue, as on a physical [bidding box](https://en.wikipedia.org/wiki/Bidding_box). A card is chosen with one click and played with a second, so a slip does not hit the table. Dummy is faced only after the opening lead. When you are declarer you play both hands. When you are dummy, your partner plays them.

Sound is synthesized in the browser: a low room hush, a rustle for the deal, a light flick and a bright plucked note for each card (the four cards of a trick climb in pitch), a chime when a trick is gathered, and short chords when a contract makes or fails. Nothing is sampled from another game. The control in the header mutes it.

Scoring is rubber, not duplicate. One hundred points below the line is a game. Two games end the rubber. The full schedule, including doubles, slams, honors, and an abandoned rubber, is in the laws panel and in `src/engine/scoring.ts`.

The same seed deals the same cards. The robots bid a short Standard American card, which is printed under Agreement. During a deal, **打法** (or `?`) opens the play book: declarer plan, trump and notrump technique, defence, and the habits this table expects. The robots wait while it is open. `Esc` closes it.
