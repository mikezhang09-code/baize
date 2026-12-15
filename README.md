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

## How a deal feels

The cloth, the compass, and the bidding grid follow the layout players already know from a club table and from sites such as [Bridge Base Online](https://news.bridgebase.com/tools-to-learn-practice-and-teach-bridge/) and [Funbridge](https://funbridge.com/faq/how-to-play). Pass is green, double is red, and redouble is blue, as on a physical [bidding box](https://en.wikipedia.org/wiki/Bidding_box). A card is chosen with one click and played with a second, so a slip does not hit the table. Dummy is faced only after the opening lead. When you are declarer you play both hands. When you are dummy, your partner plays them.

Sound is synthesized in the browser: a low room hush, a rustle for the deal, a different paper snap for each card, and short chords when a contract makes or fails. Nothing is sampled from another game. The control in the header mutes it.

Scoring is rubber, not duplicate. One hundred points below the line is a game. Two games end the rubber. The full schedule, including doubles, slams, honors, and an abandoned rubber, is in the laws panel and in `src/engine/scoring.ts`.

The same seed deals the same cards. The robots bid a short Standard American card, which is printed under Agreement. During a deal, **打法** (or `?`) opens the play book: declarer plan, trump and notrump technique, defence, and the habits this table expects. The robots wait while it is open. `Esc` closes it.
