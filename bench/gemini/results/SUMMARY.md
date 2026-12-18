# Gemini Decision 2 bidding trial (18 Dec 2026)

Gemini bid for one partnership, the robots (main at 31e6e53) for the other, seats swapped at the second table; the robots played every card. IMPs to Gemini.

| Run | Boards | Real play IMPs | Per board (95%) | Double-dummy IMPs | Cost | Latency p50 / p90 |
|---|---|---|---|---|---|---|
| seed 1218 | 20 | +20 | +1.0 ± 3.9 | −39 | $0.015 | 164 / 284 ms |
| seed 2026 | 300 | −152 | −0.51 ± 0.83 | +24 (253 boards) | $0.23 | 114 / 150 ms |

- Gemini agreed with the robot's call 64% of the time. It passed on 42% of its turns against the robots' 57%, so most differences were Gemini bidding where the robots passed.
- 258 of 300 boards ended in different contracts; Gemini won 100 boards, lost 132.
- Conclusion: no measurable gain; not worth a server for the live game.
