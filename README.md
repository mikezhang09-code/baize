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

## Playing with friends

The solo game above needs no server and stays the default. **Play with friends** on the first page makes a table on a small game server (`server/`) and gives a link to send. Each friend opens the link, picks a nickname, and picks a seat from the ones robots hold, so a friend can sit North to partner whoever took South; robots play every empty seat, so one to four people can play. Anyone seated can deal. Seats change only between deals, so nobody sees two hands of one deal: **Seats** at the table (or **Change seat** on the result) moves a player to a robot's seat at once between deals, or saves the seat for the next deal while one is on, and a player can ask another to change seats, which happens when they accept. Someone who joins during a deal watches it and sits down when the next deal starts.

**Past deals** at an online table lists the table's last 20 finished deals, kept on the server (not in the browser), to step through, download as JSON, and play again together. In a replay, **Play from here with the table** asks the others to play that deal again from the chosen call or card: every other seated player with the page open must agree (a player alone with robots starts at once), it can only start between deals, and each player again sees only their own hand. A practice deal never counts: the rubber score, the score pad and the past deals stay as they were. Once it is played out, anyone seated can go back to the rubber or try again from the same point; stopping it halfway needs the others to agree too. Past deals stay shut while a practice deal is being played, since the original shows every hand.

**Home** at the top of the table goes back to the first page from solo or online play. The solo rubber stays saved, and the first page offers **Continue the rubber** or a new one; opening the page always shows the first page, except with `#play` in the address. Leaving an online table this way keeps your seat: after the 30-second grace a robot plays it, and **Back to table** on the first page (or the table link) sits you down again.

The server deals and keeps the cards. Each page is sent only what its seat may see: its own hand, dummy once the opening lead is made, and all four hands after the deal. The seed stays on the server, since it would reveal the deal. Views come over server-sent events, with polling every two seconds if a proxy holds the stream back. A page that reloads takes its seat back with a token kept in the browser. If a player drops off, their turn waits 30 seconds, and then a robot plays for them until they are back. Each player sees the table turned so they sit at the bottom, with the real compass seats on the labels.

```bash
npm run server                 # build the page and serve it with the table server on :8080
npx vite-node server/smoke.ts -- http://localhost:8080   # play a test deal through the API
```

The **Deploy the table server to Instabox** workflow (`.github/workflows/instabox.yml`) copies the server and page to an existing Instabox machine, starts it, publishes the port as a public https link, and plays a test deal through that link. It uses the `INSTABOX_API_KEY` secret and never creates a machine. The link it prints opens the game straight from the server; from GitHub Pages, paste it under **Play with friends** as the game server. It runs by itself after each push to `main` that changes the game, but skips the restart while anyone is at a table (a page open, or dropped off in the last two minutes), since a restart closes every table; the run's summary says when it skipped. Run it by hand from the Actions tab to deploy regardless.

The **Deploy the table server to Prized** workflow (`.github/workflows/prized.yml`) serves the same game at a fixed address, https://baize.companyresearch.org, from the Prized box `dragonfruit`. It makes sure a Cloudflare Tunnel named `baize` exists and that the address points at it (`deploy/prized/cloudflare-tunnel.mjs`), copies the game to the box, and runs the game server (on 127.0.0.1:8080 only) and the tunnel as two systemd services that restart by themselves and start at boot (`deploy/prized/setup-box.sh`), then plays a test deal through the address. It uses the `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `PRIZED_API_KEY` secrets and never prints them; the Prized key only needs Boxes: Write for that one box. Like the Instabox deploy, it runs after each push to `main` that changes the game and skips the restart while anyone is at a table. The box pauses after 30 idle minutes on Prized's free credit, so a Cloudflare Worker sits in front of the address (`deploy/cloudflare/wake-worker.mjs`, deployed by **Put the waking page in front of the table server**, `.github/workflows/wake-worker.yml`). While the game server answers, it passes every request through. While the box is paused, a visit shows **Start the game server**; pressing it asks Prized to wake the box (the key stays a secret of the Worker), and the page opens the game by itself once it answers. A plain visit never wakes the box, so bots and link previews don't keep it up, and a start is accepted only from the page itself. A game action from an open page or from a GitHub Pages table link also wakes it, and the page waits as it does for Instabox. The Worker needs the Cloudflare token to have Workers Scripts: Edit and Workers Routes: Edit too; running the workflow by hand with **Test with the box paused** pauses the box (only when nobody is on the server) and wakes it through the page.

### Starting a game night

The Instabox free plan pauses the machine after 30 idle minutes. A pause keeps the server and its tables in memory, and opening the link wakes it in a few seconds, so usually you just open the link. If that ever fails (for example after the machine was stopped), run **Start the game server** (`.github/workflows/instabox-start.yml`) from the Actions tab: it wakes the machine through the link, starts the installed server only if it is not running, and never restarts a running one, so open tables survive. Tick "Only report" to see the machine's state without waking it. New code reaches the server only through the full deploy above, which restarts it and closes open tables, so the automatic deploy waits for an empty server.

On the free plan a run also ends after 120 minutes, even mid-game: the machine pauses and then rests for 5 to 20 minutes before it can wake. Tables are kept, and the page says the server is taking a short break and carries on by itself. A table made from GitHub Pages gives friends a Pages link, which opens even while the machine rests and shows that message; a link straight to the server shows an Instabox error until it is back.

## The coach

When a call or card is yours, **Suggest** shows what the robots would do in your seat and why (`src/engine/ai/coach.ts`). For a call, that means your points and shape and what the call shows under Agreement. For a card, it means the trick it wins or gives up, the tricks still needed, who has shown out, and the trumps still out. In the last ten tricks it also gives the share of sampled layouts in which the card makes or defeats the contract, and the next best card. It decides from your hand, dummy, the auction and the cards played, exactly as a robot would in your chair, and never from a hidden hand.

**Explain** asks an AI model for a fuller explanation in English or Chinese (`src/ui/coach.ts`). AI is set up the way the economy-research-hub project does it. Under **Coach**, each player picks a provider (Google Gemini, DeepSeek, Anthropic Claude, OpenAI, OpenRouter, or any OpenAI-compatible endpoint), pastes their own API key, and can check it, which loads the provider's model list. Keys stay in that browser's local storage, and the site holds no shared key. Calls go through a relay by default: the economy hub's Cloudflare Worker at `https://economy.companyresearch.org/proxy/<service>`, which only passes them on, so Explain also works where a provider is blocked, as in mainland China. Clearing the relay field calls the provider directly. The request carries the same public information as Suggest, plus Baize's suggestion and its reasons. Gemini defaults to `gemini-3.8-flash`, DeepSeek to `deepseek-chat` and Claude to `claude-haiku-5-5`; for OpenAI and OpenRouter the player picks a model from the loaded list.

## How the robots play the endgame

For the last ten tricks the robots stop following rules and analyse. They deal the cards they cannot see at random a dozen times, consistent with every card played and every suit a player has shown out of, solve each layout exactly with a double-dummy solver (`src/engine/ai/solver.ts`: alpha-beta over bitmask hands, touching cards searched once, positions cached by relative rank in a typed-array hash table, cashable top cards as a bound, and zero-window searches to value each card), and play the card that makes or defeats the contract in the most layouts (`src/engine/ai/sampler.ts`). Layouts must also fit the auction: the robots deal a few hundred candidates, replay their own bidding system on each hidden hand, and solve the ones that would have made the calls actually heard, so a 1NT opener holds 15–17 and a player who passed holds no opening bid. The sixty that fit the bidding best are then checked against the play: the robots replay every trick from the opening lead and count the cards a hidden player's rules would not have chosen holding that layout, so a defender who led the king is placed with the queen too. A layout that explains fewer calls or cards still counts, at a fifth of the weight for each one, because the human at South may bid and play differently. Each decision has a node budget, and at the table a 350 ms limit too: past it no new layout is started, and a solve still running at 700 ms is abandoned. The layouts solved so far then decide, and with fewer than four the rules do. Before trick four the rules decide. Under the same time limit, analysing nine tricks rather than eight gained about half an IMP a board, and ten rather than nine another 0.4 once the solver was made about three times faster; eleven gained nothing more, because too many decisions ran out of time.

## How the robots bid

The robots bid the Standard American card under Agreement (`src/engine/ai/bid.ts`). Over the plain system they open shapely 10–11 counts by the rule of 20, keep bidding naturally when the opponents come in after an opening and a response, make and answer negative doubles, reopen in the pass-out seat, double for takeout with three cards in the opener's suit when they have 13 and a four-card major, bid notrump slams on combined points, and use simple Blackwood once a major is agreed. In competition they keep their ranges: opener's 2NT still shows 18–19 when an overcall takes away the 1NT rebid, a reopening 1NT is answered as 11–14, and a bid the opponents pushed up a level is not read as a jump. Each of these is a switch in `BID_RULES`. Two other ideas were measured and dropped: answering partner's takeout double only outside the opponents' suits, and defending it only with strong trumps both lost IMPs.

## Measuring the robots

`npm run bench` plays a seeded team match between two versions of the robots. Each board is played at two tables with the teams swapping seats, and it is scored as duplicate in IMPs, so the luck of the cards cancels out. The report gives IMPs per board with a 95% margin, and splits the swing into boards where both tables reached the same contract (the play) and boards where they did not (mostly the auction).

```bash
npm run bench -- --boards 8000                               # baseline against itself: always 0
npm run bench -- --b play:smartDiscard=false --boards 8000   # switch off one card-play rule
npm run bench -- --b play:ruffInShortHand=false --seed 2 --verbose
```

A team is parts joined by `/`: `baseline` (the rules play the cards) or `sampler` (optionally `sampler:tricks=10,worlds=12,nodes=6000000,candidates=300,reads=60,ms=350`; `ms` adds the table's time limit, which makes results depend on the machine) for the endgame player described above, plus `play:` or `bid:` followed by switches from `PLAY_RULES` in `src/engine/ai/playCard.ts` or `BID_RULES` in `src/engine/ai/bid.ts`, such as `sampler/bid:blackwood=false`. With `--bidding-only`, a board is played only when the two tables reach different contracts, which is much faster and exact when the teams differ only in their bidding. `npm run bench:bidding -- <seed> <first> <last>` prints each board's contract, result and points for finding where the auctions go wrong, and `npm run bench:auctions -- <seed> <board> ...` prints the hands and the auction. `--json` prints the summary as JSON. A change to the robots should show a gain larger than its margin before it is kept. Robots choose cards from a `PlayerView` (`src/engine/play.ts`), which holds only the hands the player to act may see, so no team can look at a closed hand.

## How a deal feels

The cloth, the compass, and the bidding grid follow the layout players already know from a club table and from sites such as [Bridge Base Online](https://news.bridgebase.com/tools-to-learn-practice-and-teach-bridge/) and [Funbridge](https://funbridge.com/faq/how-to-play). Pass is green, double is red, and redouble is blue, as on a physical [bidding box](https://en.wikipedia.org/wiki/Bidding_box). A card is chosen with one click and played with a second, so a slip does not hit the table. Dummy is faced only after the opening lead. When you are declarer you play both hands. When you are dummy, your partner plays them.

Sound is synthesized in the browser: a low room hush, a rustle for the deal, a light flick and a bright plucked note for each card (the four cards of a trick climb in pitch), a chime when a trick is gathered, and short chords when a contract makes or fails. Nothing is sampled from another game. The control in the header mutes it.

Scoring is rubber, not duplicate. One hundred points below the line is a game. Two games end the rubber. The full schedule, including doubles, slams, honors, and an abandoned rubber, is in the laws panel and in `src/engine/scoring.ts`.

The same seed deals the same cards. The robots bid a short Standard American card, which is printed under Agreement. During a deal, **打法** (or `?`) opens the play book: declarer plan, trump and notrump technique, defence, and the habits this table expects. The robots wait while it is open. `Esc` closes it.
