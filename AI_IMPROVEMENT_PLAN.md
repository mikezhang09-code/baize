# AI Player Improvement Plan

## Review summary

The game has a sound legal baseline, but the robots are currently a deterministic rule system rather than strategic bridge players. The highest-value improvement is to add an evaluation and search layer around the existing bidding and card-play rules while keeping the current SAYC conventions as a reliable fallback.

The current AI is concentrated in:

- [`src/engine/ai/evaluate.ts`](src/engine/ai/evaluate.ts)
- [`src/engine/ai/bid.ts`](src/engine/ai/bid.ts)
- [`src/engine/ai/playCard.ts`](src/engine/ai/playCard.ts)
- [`src/engine/ai/auto.ts`](src/engine/ai/auto.ts)

The baseline review found:

- `npm test -- --run`: 73 tests passed across 10 files.
- `npm run build`: succeeds.
- The working tree remained clean after validation.
- The build emits an unrelated CSS syntax warning around `src/styles.css:344`.

## Current limitations

### Hand evaluation is too shallow

[`evaluate.ts`](src/engine/ai/evaluate.ts) uses high-card points, suit lengths, shape, and a balanced flag. It does not evaluate:

- honor quality and intermediate cards;
- controls;
- losers and quick tricks;
- source of tricks;
- suit texture;
- entries;
- likely partner fits;
- vulnerability-aware risk.

Distribution points are applied only as simple shortness points after a fit is known.

### Bidding is a deterministic cascade

[`bid.ts`](src/engine/ai/bid.ts) contains a useful subset of SAYC, including five-card-major openings, Stayman, transfers, reverse detection, support points, competitive raises, and some doubles. However, decisions are made through ordered conditionals rather than expected contract value.

The bidding system has no explicit model of:

- partner hand ranges;
- expected fit probability;
- expected tricks;
- vulnerability and rubber score;
- opponent hand ranges;
- the value of competing, sacrificing, doubling, or defending;
- slam controls and key-card information.

This makes the behavior brittle when an auction falls outside the sequences covered by the current branches.

### Card play selects one card directly

[`playCard.ts`](src/engine/ai/playCard.ts) already contains useful techniques:

- sequence leads;
- partner-suit leads and returns;
- short-hand ruffs;
- hold-up plays;
- third-hand high play;
- simple finesses;
- winner conservation;
- smart discards.

The robot still chooses one card through an ordered heuristic cascade. It does not compare candidate plays, build a contract plan, project future tricks, or search continuations.

### Hidden-hand reasoning is conservative but not probabilistic

`knownRanks` tracks the current hand, visible dummy or declarer hand, and played cards. It also detects some known voids. It does not maintain weighted distributions of unseen cards.

For example, `fourthHandThreat` generally treats the highest unseen card as a possible threat. That is safe in some positions, but it cannot distinguish likely holdings from merely possible holdings. The result is defensive and declarer play that can miss profitable finesses, safety plays, and endplays.

### The benchmark is too weak

The existing AI tests contain good fixed tactical scenarios, but the randomized checks mostly establish legality and broad completion. The current aggregate requirement that more than 35% of bid games make is not enough to measure strategic progress.

The game needs separate measurements for:

1. auction quality;
2. declarer play;
3. defense;
4. overall rubber score.

## Prioritized roadmap

| Priority | Work | Expected benefit |
| --- | --- | --- |
| P0 | Add AI telemetry and benchmark fixtures | Makes improvements measurable |
| P1 | Build explicit auction and play state features | Removes brittle rule interactions |
| P1 | Add declarer planning and trick projection | Largest visible improvement in play quality |
| P1 | Add unseen-hand inference and defense reasoning | Makes defenders less exploitable |
| P2 | Improve contract selection and competitive bidding | Produces better games, fits, doubles, and vulnerability decisions |
| P2 | Add shallow search and exact endgame solving | Converts good ideas into consistent choices |
| P3 | Add difficulty profiles and explanations | Makes strength tunable and behavior understandable |

## Phase 0: make performance measurable

Create a deterministic benchmark harness that runs large sets of seeded deals and records:

- final contract and strain;
- whether a makeable game or slam was reached;
- declarer tricks compared with a reference result;
- defensive tricks compared with a reference result;
- overtricks and undertricks;
- rubber score and expected score per deal;
- bidding errors versus play errors;
- legality and hidden-information violations;
- decision latency.

The harness should test auction, declarer play, defense, and complete deals separately. A robot that reaches the right contract but loses tricks should be measured differently from one that plays well after reaching a poor contract.

The first reference oracle should be a small exact solver for reduced positions. Once only eight or fewer cards remain, the solver can search every legal continuation. Earlier positions can use a heuristic reference player or sampled complete deals. This provides objective progress without requiring a complete bridge solver immediately.

Add decision traces containing the selected action, candidate alternatives, extracted features, and reason codes. This will make regressions explainable and help tune the evaluation function.

## Phase 1: introduce explicit decision state

Keep the current techniques, but reorganize each decision into four steps:

1. extract state features;
2. generate legal strategic candidates;
3. evaluate candidates;
4. select the best candidate with a deterministic fallback.

For bidding, candidates can include pass, a suit bid, notrump, double, and redouble. For play, candidates can include a low card, a winner, a finesse, a trump lead, a ruff, a cashing lead, and a discard.

Create an explicit decision context containing:

- contract and vulnerability;
- auction features;
- known cards and known voids;
- remaining suit lengths;
- visible hands;
- trick history;
- current trick winner;
- contract target;
- current score state;
- sampled or inferred hidden-hand information.

The public AI API should distinguish visible from hidden information. `PlayState` currently contains every hand, and `chooseCard` depends on helper functions not accidentally reading closed hands. A `PlayerView` type would make information leaks harder.

## Phase 2: improve hand and auction evaluation

Expand `HandEval` with:

- aces and kings as controls;
- quick tricks and expected winners;
- loser count;
- honor concentration and unsupported honors;
- intermediate-card quality;
- suit quality;
- stopper quality and expected notrump tricks;
- distribution points only after a fit is established;
- vulnerability and preempt risk;
- inferred partner range.

Turn the auction into a typed state machine that represents explicit agreements for:

- opening bids;
- one-level responses;
- opener rebids;
- two-over-one auctions;
- Stayman and transfers;
- weak twos and preempts;
- takeout, negative, responsive, and penalty doubles;
- balancing-seat actions;
- slam exploration.

The current SAYC rules should become reusable auction features instead of independent branches. Important existing building blocks include reverse detection, support points, transfers, and competitive raises.

Contract selection should optimize expected score rather than simply applying point thresholds. The robot should estimate the relative value of:

- 3NT;
- a major-suit game;
- a minor-suit game;
- a partscore;
- a sacrifice;
- defending;
- doubling the opponents.

Vulnerability and the rubber score should influence the choice.

Recommended bidding sequence:

1. improve one-level openings, responses, and rebids;
2. add competitive and negative doubles;
3. add balancing and sacrifice decisions;
4. add controls and key-card-style slam exploration.

## Phase 3: add a declarer plan

At the beginning of a contract, the declarer should build a plan containing:

- contract target;
- guaranteed winners;
- potential winners;
- immediate losers;
- possible finesses;
- trump-drawing requirements;
- ruffing opportunities;
- entries between the two hands;
- suits to establish;
- opponent winners that need to be held up or dislodged.

The plan should be recomputed after each trick. Its priority may change from drawing trumps to establishing a side suit, preserving an entry, taking a finesse, cashing a winner, executing a crossruff, or forcing an opponent.

Candidate plays should be scored by the number of contract tricks they preserve across sampled opponent holdings. This gives the current techniques a common objective and prevents a local heuristic from undermining the whole contract plan.

The declarer evaluator should explicitly cover:

- draw-trump versus delay-trump decisions;
- safety plays;
- hold-up plays;
- finesses and finesse alternatives;
- unblock plays;
- entry preservation;
- crossruffs;
- establishing long suits;
- elimination and endplay positions;
- squeezes when the position is small enough to analyze.

## Phase 4: model unseen hands

Create an inference module that tracks:

- known cards;
- known voids;
- remaining suit lengths;
- cards constrained by the auction;
- cards constrained by earlier plays;
- likely honor locations;
- likely distributions;
- partner signals and lead information.

Generate complete hidden deals consistent with the observations. Weight them using the auction and play history. Even several dozen sampled worlds per candidate play would be a major improvement over treating every unseen rank as equally likely.

This module should support both sides:

- declarer samples defender holdings consistent with the auction and play;
- defenders sample declarer and dummy distributions consistent with the auction and visible dummy;
- each side preserves the information boundary appropriate to that seat.

## Phase 5: strengthen defense separately

Defense needs a different objective from declarer play: maximize the probability of defeating the contract and minimize declarer’s score.

Add explicit defensive features for:

- opening-lead quality;
- partner’s bid suit and likely length;
- attack on dummy’s weakness;
- passive defense when an active lead is dangerous;
- preservation of entries;
- cashing winners before they disappear;
- forcing declarer’s trump;
- avoiding unnecessary overtricks;
- signaling agreements.

The current defense has useful sequence leads, partner-suit returns, and low-card rules. It should next compare active and passive defenses over sampled continuations instead of always selecting the first matching heuristic.

## Phase 6: add search in stages

A full bridge solver is not required for the first improvement. Use progressively stronger search:

1. exact legal move generation;
2. one-trick lookahead for winner conservation and ruff decisions;
3. two- or three-trick sampled lookahead;
4. sampled complete hidden worlds for imperfect-information decisions;
5. exact endgame search when the position is small;
6. optional Monte Carlo tree search for difficult positions.

A practical evaluation function can combine:

```text
contract success probability
+ expected overtricks
- expected undertricks
+ trump and entry safety
+ future winner potential
+ rubber score impact
```

Search must have a bounded node or time budget so the browser remains responsive. Cache hand evaluations, remaining-card maps, and repeated sampled worlds.

## Phase 7: add strength profiles and explanations

Once candidate scoring exists, expose a small number of policy profiles:

- beginner: current deterministic rules and limited inference;
- club: shallow search and basic probability;
- expert: broader sampling, stronger endgame search, and score-aware decisions.

The same decision trace can power short explanations such as:

- “Held up the ace to exhaust the opponent’s entries.”
- “Ruffed in the short-trump hand before drawing trumps.”
- “Chose 3NT because the side suits were guarded and the major fit was uncertain.”

## Testing strategy

Keep the current tactical fixtures, then add:

- opening-lead benchmarks;
- 1NT and suit-contract declarer plans;
- safety plays;
- hold-up decisions;
- entry preservation;
- trump-control decisions;
- endplays and squeezes where practical;
- negative and responsive doubles;
- competitive auctions;
- slam avoidance and slam bidding;
- vulnerability-aware sacrifices;
- hidden-information tests ensuring defenders cannot use a closed hand;
- randomized regression tests with fixed seeds and score thresholds.

Every strategy change should report a before-and-after benchmark result. A new rule should not be accepted solely because it fixes one fixture if it makes the general player worse.

## Recommended first implementation slice

1. Add the benchmark harness and decision traces.
2. Add `PlayerView`, card-count tracking, and explicit auction features.
3. Implement declarer winner and loser planning.
4. Compare a small set of candidate plays across sampled hidden worlds.
5. Add exact endgame search.
6. Use the same infrastructure to improve defense.
7. Revise bidding toward expected-score decisions.

This sequence should produce visible improvements quickly while preserving the existing deterministic SAYC and card-play techniques as the fallback path.
