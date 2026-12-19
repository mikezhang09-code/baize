# Rubber bridge, as this table plays it

This is an original summary of the laws the program enforces. It is not a copy of the Laws of Duplicate Bridge. The code that decides a score is `src/engine/scoring.ts`, and the numbers are locked in by `tests/scoring.test.ts`.

## Partnerships and the deck

Four players sit North, East, South, and West. North–South play against East–West. The deck has 52 cards. Suits in the auction rank clubs, then diamonds, hearts, spades, and notrump. In the play of the cards an ace is high and a two is low.

You sit South. Your partner is North. The other two seats are played by the table’s robots.

## The deal

The dealer gives one card at a time, clockwise, beginning with the player on the dealer’s left, until each player has 13. The deal passes to the left after every deal, including a deal in which nobody bids.

## The auction

The dealer speaks first. A call is one of:

- pass
- double
- redouble
- a bid: a level from 1 to 7 and a strain (clubs, diamonds, hearts, spades, or notrump)

A bid is legal only when it outranks the previous bid, either by a higher level or by a higher strain at the same level. Notrump is the highest strain.

Double is allowed only when the last bid belongs to the opponents and that bid is not already doubled or redoubled. Redouble is allowed only when the opponents have doubled your side’s last bid. Any new bid cancels a double or redouble that was hanging over the previous bid.

If all four players pass, the deal is thrown in and scored as nothing. Otherwise the auction ends when three passes follow a bid. The last bid is the contract.

Declarer is not always the player who made the final bid. Declarer is the first player on the contracting side who named that strain. Declarer’s partner is dummy.

## The play

The opponent on declarer’s left leads to the first trick. Dummy’s hand is then placed face up, and declarer plays both hands. A player who still holds the suit that was led must play one of those cards. This program refuses an illegal card instead of applying the revoke penalties used at a physical table.

The highest card of the suit led wins the trick, unless one or more trumps are played, in which case the highest trump wins. The winner of the trick leads to the next one. Thirteen tricks are played.

The contract promises six tricks plus its level. Tricks beyond that are overtricks. If declarer’s side takes fewer tricks than promised, the contract is defeated by the difference.

## The score

This is rubber bridge, not duplicate. There is no instant 300 or 500 bonus just for bidding and making a game. Game is a race to 100 points below the line.

Only the tricks that were bid, and made, are written below the line:

| Strain | Each contracted trick |
| --- | --- |
| Clubs or diamonds | 20 |
| Hearts or spades | 30 |
| Notrump | 40 for the first, then 30 |

A doubled contract multiplies that trick score by two. A redoubled contract multiplies it by four. A side that reaches 100 below the line wins a game. A line is drawn under both sides. Those trick points still count in the final total, but they no longer count toward the next game. A side that has won a game is vulnerable on the deals that follow.

Above the line:

- Undoubled overtricks score their ordinary trick value. Notrump overtricks are 30, not 40.
- Doubled overtricks score 100 each when not vulnerable and 200 when vulnerable. Redoubled overtricks score 200 or 400.
- A doubled contract that is made scores an extra 50. A redoubled contract that is made scores an extra 100. Nothing is added if the contract fails.
- A small slam that is bid and made scores 500 not vulnerable, or 750 vulnerable. A grand slam scores 1000 or 1500. Taking twelve tricks in a game contract is not a slam bonus.
- Undoubled undertricks score 50 each not vulnerable and 100 vulnerable, and they are given to the defenders.
- Doubled undertricks, not vulnerable, are 100 for the first, 200 for the second, 200 for the third, and 300 for each after that.
- Doubled undertricks, vulnerable, are 200 for the first and 300 for each after that.
- Redoubled undertricks are twice the doubled penalty.

Honors are a rubber-bridge extra, scored above the line to the side that holds them even if that side is defending:

- four of the five trump honors (ace, king, queen, jack, ten) in one hand: 100
- all five in one hand: 150
- four aces in one hand, and only when the contract is notrump: 150

Honors split between the two partners do not count.

The rubber ends when a side wins its second game. That side is given 700 above the line if the opponents never won a game, and 500 if they did. The side with the higher total wins. Large penalties can leave the side that won two games behind on points.

If the rubber is ended early, the side that alone has a game scores 300, and the side that alone has a partscore in the open game scores 100. When both sides have a game, or both have a partscore, that bonus is not given. Those are the unfinished-rubber bonuses in the 1993 laws, used here instead of the 700 or 500 for a rubber played to the end.

## The robots’ agreement

The robots bid a plain five-card-major system. Openings of one of a suit start at about 12 high-card points. 1NT is a balanced 15–17 without a five-card major. A balanced 18–19 opens one of a minor and rebids 2NT. 2NT is 20–21. 2♣ is strong. Weak two-bids and three-level preempts show long suits and less than an opening hand. Over 1NT, 2♣ asks for a major and 2♦ or 2♥ transfers. Raises of a major are invitational at the three level and game with more; a doubleton counts one extra point, a singleton two, and a void three. With five or more cards in partner's minor and no four-card major, a jump to three is a 10–12 limit raise, and 13 or more bids game: 3NT with a guard in every other suit, otherwise five of the minor. They choose a call from their own hand only, and in the play they see dummy only after the opening lead.

## Sources

The shape of the game is the one described in public references such as the [contract bridge](https://en.wikipedia.org/wiki/Contract_bridge) article and club scoring sheets. The doubled-penalty steps are the scale used since the late-1980s laws, shared by rubber and duplicate. A teaching write-up of the trick score is at [RarePike’s scoring guide](https://rarepike.com/bridge/scoring-guide/). The text above is paraphrased for this project and is not a quotation of those pages.
