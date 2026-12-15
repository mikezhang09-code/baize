import { formatRank, parseCards, sortHand, SUIT_GLYPH } from "../engine/cards";
import type { Card } from "../engine/types";
import { copy, type Lang } from "./i18n";
import { PLAY_LESSONS } from "./playLessons";
import type { Model } from "./model";

type Text = Record<Lang, string>;

interface HandShow {
  who: Text;
  cards: string;
  /** A fragment, such as one defender’s key cards, not a 13-card hand. */
  sample?: boolean;
}

interface Choice {
  id: string;
  label: Text;
  correct: boolean;
}

interface Quiz {
  kind: "quiz";
  id: string;
  title: Text;
  setup: Text;
  hands: HandShow[];
  choices: Choice[];
  why: Text;
  /** High-card points of the first hand. Checked by the lesson test. */
  points: number;
}

interface StoryStep {
  who: Text;
  cards: string;
  /** Both partnership hands, shown together so the auction can be read as a conversation. */
  hands?: HandShow[];
  call: string;
  text: Text;
  /** A few honour cards used to show the scale, not a dealt hand. */
  sample?: boolean;
  auction?: Text;
}

export type Track = "bid" | "play";
export type Level = "basic" | "middle" | "advanced";

interface Story {
  kind: "story";
  id: string;
  title: Text;
  intro: Text;
  steps: StoryStep[];
  level?: Level;
}

export type Lesson = Quiz | Story;

export const LESSONS: Lesson[] = [
  {
    kind: "story",
    id: "count-points",
    title: { en: "Which cards are worth points", zh: "哪些牌算点" },
    intro: {
      en: "Before any bid, count the high-card points. Only four ranks count. Everything else is zero.",
      zh: "叫牌之前先数大牌点。只有四种牌算点，其余都是 0。",
    },
    steps: [
      {
        who: { en: "The four cards that count", zh: "算点的四种牌" },
        cards: "AS KH QD JC",
        call: "A=4  K=3  Q=2  J=1",
        sample: true,
        text: {
          en: "An ace is 4, a king is 3, a queen is 2, and a jack is 1. The same values apply in every suit. A ten, and every card below it, is 0. Four suits give 4 × (4+3+2+1) = 40 points in the whole deck.",
          zh: "A 是 4 点，K 是 3 点，Q 是 2 点，J 是 1 点。每门花色都一样。10 以及比 10 小的牌，全部是 0 点。四门花色合起来是 4 × (4+3+2+1) = 40 点，这就是整副牌的大牌点。",
        },
      },
      {
        who: { en: "Add them one suit at a time", zh: "一门一门相加" },
        cards: "AS KS JS 7S 2S KH QH 5H 8D 4D QC 9C 3C",
        call: "15",
        text: {
          en: "Spades: ace 4, king 3, jack 1, and the 7 and 2 are 0, so 8. Hearts: king 3 and queen 2, so 5. Diamonds: 8 and 4 are both 0. Clubs: queen 2, and the 9 and 3 are 0. The hand is 8+5+0+2 = 15. Small cards do not add points, but length still matters: this hand has five spades.",
          zh: "黑桃：A 是 4，K 是 3，J 是 1，7 和 2 是 0，这门 8 点。红心：K 是 3，Q 是 2，这门 5 点。方块：8 和 4 都是 0。梅花：Q 是 2，9 和 3 是 0。整手牌是 8+5+0+2 = 15 点。小牌不加分，但张数仍然有用：这手牌有五张黑桃。",
        },
      },
      {
        who: { en: "What the total is for", zh: "这个数字用来做什么" },
        cards: "",
        call: "",
        text: {
          en: "About 12 points is enough to open the bidding. About 6 is enough to answer your partner. When the two hands together have about 25, the partnership looks for a game. Every later lesson uses this same count.",
          zh: "大约 12 点就可以开叫。大约 6 点就可以应同伴的叫牌。两边加起来大约 25 点，才去考虑成局。后面每一课说的点数，都是用这个办法数出来的。",
        },
      },
    ],
  },
  {
    kind: "quiz",
    id: "count-practice",
    title: { en: "Count a hand yourself", zh: "自己数一手数" },
    setup: {
      en: "Ace 4, king 3, queen 2, jack 1. Tens and smaller cards are 0. How many points is this hand?",
      zh: "A 算 4，K 算 3，Q 算 2，J 算 1。10 和更小的牌算 0。这手牌一共几点？",
    },
    hands: [
      {
        who: { en: "Your hand", zh: "你的牌" },
        cards: "AS QS 8S 4S KH 7H 3H JD 9D 5D KC 6C 4C",
      },
    ],
    choices: [
      { id: "10", label: { en: "10 points", zh: "10 点" }, correct: false },
      { id: "13", label: { en: "13 points", zh: "13 点" }, correct: true },
      { id: "16", label: { en: "16 points", zh: "16 点" }, correct: false },
    ],
    why: {
      en: "Spades: ace 4 and queen 2, the 8 and 4 are 0, so 6. Hearts: king 3, the 7 and 3 are 0. Diamonds: jack 1, the 9 and 5 are 0. Clubs: king 3, the 6 and 4 are 0. That is 6+3+1+3 = 13. The ten is not in this hand, and it would have been 0 anyway.",
      zh: "黑桃：A 是 4，Q 是 2，8 和 4 是 0，这门 6 点。红心：K 是 3，7 和 3 是 0。方块：J 是 1，9 和 5 是 0。梅花：K 是 3，6 和 4 是 0。加起来 6+3+1+3 = 13。这手牌里没有 10；就算有，10 也是 0 点。",
    },
    points: 13,
  },
  {
    kind: "quiz",
    id: "open-spade",
    title: { en: "Open a five-card major", zh: "用五张高花开叫" },
    setup: {
      en: "Nobody has bid. It is your first call. Count the aces, kings, queens and jacks, then look at the longest suit.",
      zh: "还没有人叫牌。轮到你第一次开口。先数 A、K、Q、J，再看最长的花色。",
    },
    hands: [
      {
        who: { en: "Your hand · 15 points", zh: "你的牌 · 15 点" },
        cards: "AS KS JS 7S 2S KH QH 5H 8D 4D QC 9C 3C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: false },
      { id: "1C", label: { en: "1♣", zh: "1♣" }, correct: false },
      { id: "1S", label: { en: "1♠", zh: "1♠" }, correct: true },
      { id: "1NT", label: { en: "1NT", zh: "1NT" }, correct: false },
    ],
    why: {
      en: "Fifteen points is an opening bid. Spades is a five-card major, so the opening is 1♠. 1NT would show a balanced 15–17 with no five-card major. Pass leaves partner nothing to work with.",
      zh: "15 点够开叫。黑桃是五张高花，所以开叫 1♠。1NT 是 15–17 点、没有五张高花的平均牌。不叫会让同伴完全不知道你的牌。",
    },
    points: 15,
  },
  {
    kind: "quiz",
    id: "open-nt",
    title: { en: "Open 1NT", zh: "开叫 1NT" },
    setup: {
      en: "Again you are first to speak. Look at the shape as well as the points. A balanced hand has no singleton and at most one doubleton.",
      zh: "还是由你先叫。除了点数，还要看牌型。平均牌型没有单张，最多一个双张。",
    },
    hands: [
      {
        who: { en: "Your hand · 16 points, balanced", zh: "你的牌 · 16 点，平均牌型" },
        cards: "AS JS 6S KH QH 3H QD JD 8D 2D KC 7C 4C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: false },
      { id: "1D", label: { en: "1♦", zh: "1♦" }, correct: false },
      { id: "1NT", label: { en: "1NT", zh: "1NT" }, correct: true },
    ],
    why: {
      en: "Sixteen points and a 4-3-3-3 shape is the textbook 1NT. Opening 1♦ would promise an unbalanced hand or a longer minor, and partner would not know you have 15–17.",
      zh: "16 点、4-3-3-3，正是 1NT。开叫 1♦ 会让同伴以为你牌不平均，或者低花更长，也看不出你有 15–17 点。",
    },
    points: 16,
  },
  {
    kind: "quiz",
    id: "raise-two",
    title: { en: "A simple raise", zh: "简单加叫" },
    setup: {
      en: "Partner opened 1♥, and the next player passed. You have support when you hold three or more cards in that major.",
      zh: "同伴开叫 1♥，下家不叫。你有三张或更多这门高花，就是有支持。",
    },
    hands: [
      {
        who: { en: "Your hand · 7 points", zh: "你的牌 · 7 点" },
        cards: "8S 6S QH JH 7H 4H AD 9D 5D 2D TC 6C 3C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: false },
      { id: "1NT", label: { en: "1NT", zh: "1NT" }, correct: false },
      { id: "2H", label: { en: "2♥", zh: "2♥" }, correct: true },
      { id: "4H", label: { en: "4♥", zh: "4♥" }, correct: false },
    ],
    why: {
      en: "Seven points and four hearts is a single raise to 2♥. That shows about 6–9 and support. Pass hides the fit. 4♥ promises enough for game, closer to 13 points opposite an opening bid. 1NT denies heart support.",
      zh: "7 点、四张红心，加叫到 2♥。这表示大约 6–9 点并且有支持。不叫会把配合藏起来。4♥ 表示已经够成局，对面开叫时你这边更接近 13 点。1NT 等于否认有红心支持。",
    },
    points: 7,
  },
  {
    kind: "quiz",
    id: "raise-game",
    title: { en: "Bid the game", zh: "直接叫到成局" },
    setup: {
      en: "Partner opened 1♥ again. Game in a major is the four level. Add your points to a minimum opening of about 12.",
      zh: "同伴又开叫了 1♥。高花成局在四阶。把你的点加上同伴至少大约 12 点。",
    },
    hands: [
      {
        who: { en: "Your hand · 17 points", zh: "你的牌 · 17 点" },
        cards: "KS 6S QH JH 7H 4H AD KD 5D 2D AC 6C 3C",
      },
    ],
    choices: [
      { id: "2H", label: { en: "2♥", zh: "2♥" }, correct: false },
      { id: "3H", label: { en: "3♥", zh: "3♥" }, correct: false },
      { id: "4H", label: { en: "4♥", zh: "4♥" }, correct: true },
    ],
    why: {
      en: "Seventeen points plus partner’s opening is more than the 25 or so you want for game, and you have four hearts. Bid 4♥. 2♥ would show 6–9. 3♥ would show 10–12 and ask partner whether to go on. You already know.",
      zh: "17 点加上同伴的开叫，已经超过成局大约要的 25 点，而且你有四张红心。叫 4♥。2♥ 只表示 6–9 点。3♥ 表示 10–12 点，还要问同伴去不去。你已经知道该去。",
    },
    points: 17,
  },
  {
    kind: "quiz",
    id: "three-nt",
    title: { en: "Game opposite 1NT", zh: "同伴 1NT 之后叫成局" },
    setup: {
      en: "Partner opened 1NT, showing 15–17 and a balanced hand. The next player passed. 3NT is game and needs nine tricks.",
      zh: "同伴开叫 1NT，表示 15–17 点、平均牌型。下家不叫。3NT 就是成局，需要 9 墩。",
    },
    hands: [
      {
        who: { en: "Your hand · 13 points", zh: "你的牌 · 13 点" },
        cards: "KS 8S 3S AH 9H 4H QD TD 7D 2D KC JC 5C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: false },
      { id: "2NT", label: { en: "2NT", zh: "2NT" }, correct: false },
      { id: "3NT", label: { en: "3NT", zh: "3NT" }, correct: true },
    ],
    why: {
      en: "Thirteen opposite 15–17 is enough for game. Bid 3NT. 2NT would invite, showing about 8–9, and partner might pass with a minimum. Pass leaves you in 1NT with a combined 28 points.",
      zh: "你 13 点，对面 15–17，够成局。叫 3NT。2NT 只是邀请，大约 8–9 点，同伴牌小就可能停。不叫会把两边将近 28 点留在 1NT 里。",
    },
    points: 13,
  },
  {
    kind: "quiz",
    id: "pass-nt",
    title: { en: "Pass a weak hand", zh: "牌弱就不叫" },
    setup: {
      en: "Partner opened 1NT. You do not have to bid just because partner did. Stayman, 2♣, promises about 8 points.",
      zh: "同伴开叫 1NT。同伴叫了，不代表你也必须叫。2♣ 斯台曼大约要 8 点。",
    },
    hands: [
      {
        who: { en: "Your hand · 1 point", zh: "你的牌 · 1 点" },
        cards: "8S 6S 4S 9H 7H 3H JD 8D 5D TC 6C 4C 2C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: true },
      { id: "2C", label: { en: "2♣", zh: "2♣" }, correct: false },
      { id: "3NT", label: { en: "3NT", zh: "3NT" }, correct: false },
    ],
    why: {
      en: "One point opposite 1NT is a pass. 2♣ would ask for a major and promise values you do not have. 3NT needs about 10 points. Trust the opening bid and get out of the way.",
      zh: "对面 1NT，你只有 1 点，应该不叫。2♣ 是在问高花，而且承诺你并没有的牌力。3NT 大约要 10 点。相信同伴的开叫，不要再加高。",
    },
    points: 1,
  },
  {
    kind: "quiz",
    id: "takeout",
    title: { en: "A takeout double", zh: "技术性加倍" },
    setup: {
      en: "The opponent on your right opened 1♠. A double of a low suit bid, when you have not bid yet, asks partner to choose another suit.",
      zh: "你右手的对手开叫了 1♠。你还没有叫过牌时，对低阶花色加倍，是请同伴另选一门花色。",
    },
    hands: [
      {
        who: { en: "Your hand · 14 points", zh: "你的牌 · 14 点" },
        cards: "5S AH QH 7H 4H KD JD 8D 3D AC 9C 6C 2C",
      },
    ],
    choices: [
      { id: "pass", label: { en: "Pass", zh: "不叫" }, correct: false },
      { id: "2H", label: { en: "2♥", zh: "2♥" }, correct: false },
      { id: "X", label: { en: "Double", zh: "加倍" }, correct: true },
    ],
    why: {
      en: "You are short in spades and you have support for the other three suits, with opening values. Double. 2♥ would promise five hearts. You have four. Pass would hide a 14-point hand.",
      zh: "你黑桃短，另外三门都有支持，而且有开叫的牌力。加倍。2♥ 表示五张红心，你只有四张。不叫会把 14 点藏起来。",
    },
    points: 14,
  },
  {
    kind: "story",
    id: "invite",
    title: { en: "An invitation, then stop", zh: "邀请，然后停下来" },
    intro: {
      en: "Both hands stay on the table for the whole auction. In a real deal you would see only your own cards. Here you can watch how the two hands answer each other.",
      zh: "这一课把南北两手牌始终摊开。真正打牌时每人只能看见自己的牌。这里是为了看清两手牌怎样互相回答。",
    },
    steps: [
      {
        who: { en: "North opens", zh: "北开叫" },
        cards: "",
        hands: [
          { who: { en: "North · 14 points · five spades", zh: "北 · 14 点 · 五张黑桃" }, cards: "KS QS 8S 5S 3S AH 4H KD 7D 2D QC 8C 6C" },
          { who: { en: "South · 11 points · four spades", zh: "南 · 11 点 · 四张黑桃" }, cards: "AS JS 7S 2S 8H 6H 3H AD QD 5D TC 9C 4C" },
        ],
        call: "1♠",
        auction: { en: "Auction: 1♠", zh: "叫牌：1♠" },
        text: {
          en: "North can see only the 14 points and five spades, so the opening is 1♠, not 1NT. South’s hand is shown so you can see the fit that North does not know about yet: four spades and 11 points opposite.",
          zh: "北只能看见自己的 14 点和五张黑桃，所以开叫 1♠，而不是 1NT。南的牌摊在这里，是让你先看见北还不知道的配合：对面有四张黑桃和 11 点。",
        },
      },
      {
        who: { en: "South invites", zh: "南发出邀请" },
        cards: "",
        hands: [
          { who: { en: "North · 14 · five spades", zh: "北 · 14 点 · 五张黑桃" }, cards: "KS QS 8S 5S 3S AH 4H KD 7D 2D QC 8C 6C" },
          { who: { en: "South · 11 · four spades", zh: "南 · 11 点 · 四张黑桃" }, cards: "AS JS 7S 2S 8H 6H 3H AD QD 5D TC 9C 4C" },
        ],
        call: "3♠",
        auction: { en: "Auction: 1♠ – Pass – 3♠", zh: "叫牌：1♠ — 不叫 — 3♠" },
        text: {
          en: "South hears 1♠ and looks at both pieces of news: four-card support, and 11 points. Five plus four is a nine-card spade fit. 14+11 is 25, right on the edge of game. 3♠ does not bid the game. It asks North to bid 4♠ only with something extra.",
          zh: "南听见 1♠，同时看两件事：自己有四张支持，还有 11 点。五张加四张，黑桃是九张配合。14+11 正好 25，卡在成局的边上。3♠ 不是自己叫成局，而是问北：只有牌力多出来，才叫 4♠。",
        },
      },
      {
        who: { en: "North stops", zh: "北停下来" },
        cards: "",
        hands: [
          { who: { en: "North · minimum opening", zh: "北 · 最小的开叫" }, cards: "KS QS 8S 5S 3S AH 4H KD 7D 2D QC 8C 6C" },
          { who: { en: "South · invited, and waits", zh: "南 · 邀请之后等同伴" }, cards: "AS JS 7S 2S 8H 6H 3H AD QD 5D TC 9C 4C" },
        ],
        call: "Pass",
        auction: { en: "Auction: 1♠ – Pass – 3♠ – Pass – Pass", zh: "叫牌：1♠ — 不叫 — 3♠ — 不叫 — 不叫" },
        text: {
          en: "North’s 14 is a minimum opening, with no extra ace or a sixth spade. The invitation asked for more, so North passes. They play 3♠, nine tricks, not a game. If South had held 13 instead of 11, South would have bid 4♠ without asking.",
          zh: "北的 14 点只是最小开叫，没有额外的 A，也没有第六张黑桃。邀请要的是更多，所以北不叫。定约停在 3♠，要 9 墩，还不是成局。如果南是 13 点而不是 11 点，南会自己叫 4♠，不必再问。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "heart-game",
    title: { en: "A heart fit, bid to game", zh: "红心配合，叫到成局" },
    intro: {
      en: "Both hands are face up. Watch the fit and the combined points, then the call each partner makes from their own hand.",
      zh: "两手牌都摊开。先看配合和两边的点数，再看每一家根据自己的牌叫什么。",
    },
    steps: [
      {
        who: { en: "North opens 1♥", zh: "北开叫 1♥" },
        cards: "",
        hands: [
          { who: { en: "North · 13 points · five hearts", zh: "北 · 13 点 · 五张红心" }, cards: "AH KH JH 8H 4H KS 7S 2S QD 6D 3D 9C 5C" },
          { who: { en: "South · 13 points · four hearts", zh: "南 · 13 点 · 四张红心" }, cards: "QH TH 6H 3H AS 8S 4S AD 9D 5D KC 7C 4C" },
        ],
        call: "1♥",
        auction: { en: "Auction: 1♥", zh: "叫牌：1♥" },
        text: {
          en: "North has 13 points and five hearts, so the opening is 1♥. South already has four hearts. North cannot see that yet. The opening only describes North.",
          zh: "北有 13 点、五张红心，开叫 1♥。南已经有四张红心，可是北还看不见。开叫只描述北自己的牌。",
        },
      },
      {
        who: { en: "South bids the game", zh: "南直接叫成局" },
        cards: "",
        hands: [
          { who: { en: "North · five hearts", zh: "北 · 五张红心" }, cards: "AH KH JH 8H 4H KS 7S 2S QD 6D 3D 9C 5C" },
          { who: { en: "South · four hearts · 13 points", zh: "南 · 四张红心 · 13 点" }, cards: "QH TH 6H 3H AS 8S 4S AD 9D 5D KC 7C 4C" },
        ],
        call: "4♥",
        auction: { en: "Auction: 1♥ – Pass – 4♥", zh: "叫牌：1♥ — 不叫 — 4♥" },
        text: {
          en: "South adds the two hands together. Five hearts opposite four is a nine-card fit. 13 opposite an opening bid of about 12 is enough for game, and South has 13, not 8. 2♥ would be too weak. 3♥ would still be asking. 4♥ says: we belong in game in hearts.",
          zh: "南把两手牌合在一起看。五张红心对四张，是九张配合。同伴开叫大约 12 点，南自己有 13 点，够成局，不是只有 8 点。2♥ 太弱，3♥ 还在问。4♥ 的意思是：我们就打红心成局。",
        },
      },
      {
        who: { en: "North passes 4♥", zh: "北放过 4♥" },
        cards: "",
        hands: [
          { who: { en: "North", zh: "北" }, cards: "AH KH JH 8H 4H KS 7S 2S QD 6D 3D 9C 5C" },
          { who: { en: "South", zh: "南" }, cards: "QH TH 6H 3H AS 8S 4S AD 9D 5D KC 7C 4C" },
        ],
        call: "Pass",
        auction: { en: "Contract: 4♥ by North", zh: "定约：北打 4♥" },
        text: {
          en: "4♥ already places the contract. North does not bid higher: a slam wants about 33 points together, and 13+13 is 26. They have agreed the suit and the level. North will be declarer, because North bid hearts first.",
          zh: "4♥ 已经把定约放好了。北不再往上叫：满贯大约要两边 33 点，13+13 只有 26。花色和阶数都商量好了。庄家是北，因为红心是北先叫出来的。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "nt-game",
    title: { en: "Notrump game, no major fit", zh: "没有高花配合，打无将成局" },
    intro: {
      en: "These two hands never find a major suit together. The auction still reaches game, in notrump.",
      zh: "这两手牌凑不出高花配合，叫牌仍然走到成局，落在无将上。",
    },
    steps: [
      {
        who: { en: "North opens 1NT", zh: "北开叫 1NT" },
        cards: "",
        hands: [
          { who: { en: "North · 16 points · balanced", zh: "北 · 16 点 · 平均牌型" }, cards: "AS JS 8S 4S KH QH 3H QD JD 7D 2D KC 6C" },
          { who: { en: "South · 10 points · balanced", zh: "南 · 10 点 · 平均牌型" }, cards: "KS 7S 2S JH 8H 5H KD 9D 4D QC JC 8C 3C" },
        ],
        call: "1NT",
        auction: { en: "Auction: 1NT", zh: "叫牌：1NT" },
        text: {
          en: "North is balanced, with 16 points and no five-card major. That is 1NT. South has 10 points, also balanced, and no four-card major either. You can already see that spades and hearts will not be trumps.",
          zh: "北是平均牌型，16 点，没有五张高花，所以开叫 1NT。南也是平均牌型，10 点，同样没有四张高花。现在就能看出，黑桃和红心都不会成为将牌。",
        },
      },
      {
        who: { en: "South bids 3NT", zh: "南叫 3NT" },
        cards: "",
        hands: [
          { who: { en: "North · 15–17, balanced", zh: "北 · 15–17 点，平均" }, cards: "AS JS 8S 4S KH QH 3H QD JD 7D 2D KC 6C" },
          { who: { en: "South · 10, no major to look for", zh: "南 · 10 点，不必再找高花" }, cards: "KS 7S 2S JH 8H 5H KD 9D 4D QC JC 8C 3C" },
        ],
        call: "3NT",
        auction: { en: "Auction: 1NT – Pass – 3NT", zh: "叫牌：1NT — 不叫 — 3NT" },
        text: {
          en: "South does not use Stayman, because South has no four-card major to find. 10 points opposite 15–17 is enough for game, so 2NT would be too timid. 3NT asks North to play nine tricks with no trump suit. Together the hands have 26 points.",
          zh: "南没有四张高花，不必叫 2♣ 去找。10 点对 15–17 点已经够成局，叫 2NT 就太小了。3NT 是请北打无将，拿 9 墩。两边合计 26 点。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "stay-man",
    title: { en: "Stayman finds the heart fit", zh: "斯台曼找到红心配合" },
    intro: {
      en: "Partner opened 1NT. Responder has a four-card heart suit and enough points for game, but must ask before choosing the denomination.",
      zh: "同伴开叫了 1NT。应叫的一家有四张红心，也够成局，可是要先问一声，才知道定约该落在红心还是无将。",
    },
    steps: [
      {
        who: { en: "North opens 1NT", zh: "北开叫 1NT" },
        cards: "",
        hands: [
          { who: { en: "North · 16 · four hearts", zh: "北 · 16 点 · 四张红心" }, cards: "AS 8S 3S AH QH 7H 4H KD 8D 2D KC 6C 5C" },
          { who: { en: "South · 13 · four hearts", zh: "南 · 13 点 · 四张红心" }, cards: "KS 7S 4S KH JH 6H 5H QD 9D 3D AC 8C 2C" },
        ],
        call: "1NT",
        auction: { en: "Auction: 1NT", zh: "叫牌：1NT" },
        text: {
          en: "North’s 16 points and balanced shape are a 1NT opening, even with four hearts. South also has four hearts. Neither partner knows about the eight-card fit until someone asks.",
          zh: "北 16 点、平均牌型，即使有四张红心，开叫仍然是 1NT。南也有四张红心。在有人发问之前，两人都不知道已经有了八张红心配合。",
        },
      },
      {
        who: { en: "South asks with 2♣", zh: "南用 2♣ 询问" },
        cards: "",
        hands: [
          { who: { en: "North · has a heart suit to show", zh: "北 · 有红心可以示" }, cards: "AS 8S 3S AH QH 7H 4H KD 8D 2D KC 6C 5C" },
          { who: { en: "South · four hearts, game values", zh: "南 · 四张红心，够成局" }, cards: "KS 7S 4S KH JH 6H 5H QD 9D 3D AC 8C 2C" },
        ],
        call: "2♣",
        auction: { en: "Auction: 1NT – 2♣", zh: "叫牌：1NT — 2♣" },
        text: {
          en: "2♣ does not mean clubs. Over 1NT it asks: do you have a four-card major? South promises at least about 8 points by asking. With 13, South intends to reach game after the answer.",
          zh: "这里的 2♣ 不是要打梅花。在 1NT 之后，它的意思是：你有没有四张高花？南用这个问法，至少承诺大约 8 点。南有 13 点，准备听完回答再叫到成局。",
        },
      },
      {
        who: { en: "North shows hearts, South bids game", zh: "北示红心，南叫成局" },
        cards: "",
        hands: [
          { who: { en: "North bids 2♥", zh: "北叫 2♥" }, cards: "AS 8S 3S AH QH 7H 4H KD 8D 2D KC 6C 5C" },
          { who: { en: "South bids 4♥", zh: "南叫 4♥" }, cards: "KS 7S 4S KH JH 6H 5H QD 9D 3D AC 8C 2C" },
        ],
        call: "2♥ then 4♥",
        auction: { en: "Auction: 1NT – 2♣ – 2♥ – 4♥", zh: "叫牌：1NT — 2♣ — 2♥ — 4♥" },
        text: {
          en: "North bids 2♥ to show four hearts. South’s four hearts make an eight-card fit, and 16+13 is far more than 25, so South bids 4♥. Without the 2♣ question they might have stumbled into 3NT and missed the heart game. North is declarer: North bid hearts first.",
          zh: "北叫 2♥，表示有四张红心。南的四张凑成八张配合，16+13 远超过 25，所以南叫 4♥。如果没有 2♣ 这一问，他们可能停在 3NT，错过红心成局。庄家是北，因为红心是北先叫的。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "part-score",
    title: { en: "A fit that stays below game", zh: "有配合，但不到成局" },
    intro: {
      en: "A fit is not the same thing as a game. These hands belong in spades, and they belong in a partscore.",
      zh: "有配合，不等于该叫成局。这两手牌应该打黑桃，而且应该停在部分定约。",
    },
    steps: [
      {
        who: { en: "North opens 1♠", zh: "北开叫 1♠" },
        cards: "",
        hands: [
          { who: { en: "North · 12 points · five spades", zh: "北 · 12 点 · 五张黑桃" }, cards: "KS QS 8S 5S 3S AH 4H KD 7D 2D 8C 6C 5C" },
          { who: { en: "South · 7 points · three spades", zh: "南 · 7 点 · 三张黑桃" }, cards: "JS 7S 4S 8H 6H 3H AD QD 5D TC 9C 4C 2C" },
        ],
        call: "1♠",
        auction: { en: "Auction: 1♠", zh: "叫牌：1♠" },
        text: {
          en: "Twelve points and five spades is enough to open 1♠. South has three spades, so a fit exists: five plus three is eight. South has only 7 points. Together they have 19, well short of 25.",
          zh: "12 点、五张黑桃，够开叫 1♠。南有三张黑桃，配合是有的：五张加三张是八张。可是南只有 7 点。两边合计 19，离 25 还远。",
        },
      },
      {
        who: { en: "South raises to 2♠, and North passes", zh: "南加叫到 2♠，北不叫" },
        cards: "",
        hands: [
          { who: { en: "North passes a minimum", zh: "北是最小开叫，选择不叫" }, cards: "KS QS 8S 5S 3S AH 4H KD 7D 2D 8C 6C 5C" },
          { who: { en: "South’s raise shows 6–9", zh: "南的加叫表示 6–9 点" }, cards: "JS 7S 4S 8H 6H 3H AD QD 5D TC 9C 4C 2C" },
        ],
        call: "2♠, then Pass",
        auction: { en: "Auction: 1♠ – Pass – 2♠ – Pass – Pass", zh: "叫牌：1♠ — 不叫 — 2♠ — 不叫 — 不叫" },
        text: {
          en: "South bids 2♠: support, and about 6–9 points. That is not an invitation. North, with a bare 12, has nothing to add and passes. 2♠ needs eight tricks. Bidding 4♠ would promise a game the combined hands do not have.",
          zh: "南叫 2♠：有支持，大约 6–9 点。这不是邀请。北只有刚够开叫的 12 点，没有可加的牌力，于是不叫。2♠ 要 8 墩。如果叫到 4♠，就是承诺了一副两边并没有的成局牌。",
        },
      },
    ],
  },
];

export function activeLessons(track: Track): Lesson[] {
  return track === "play" ? PLAY_LESSONS : LESSONS;
}

const LEVEL_NAME: Record<Lang, Record<Level, string>> = {
  en: { basic: "Beginner", middle: "Intermediate", advanced: "Advanced" },
  zh: { basic: "初级", middle: "中级", advanced: "高级" },
};

export function pageCount(lesson: Lesson): number {
  return lesson.kind === "story" ? lesson.steps.length : 1;
}

export function lessonHands(lesson: Lesson): string[] {
  if (lesson.kind === "quiz") return lesson.hands.map((hand) => hand.cards);
  const found: string[] = [];
  for (const step of lesson.steps) {
    if (step.sample) continue;
    if (step.hands?.length) {
      for (const hand of step.hands) if (hand.cards.trim() && !hand.sample) found.push(hand.cards);
    } else if (step.cards.trim()) found.push(step.cards);
  }
  return found;
}

function face(card: Card): string {
  const red = card.suit === "H" || card.suit === "D" ? " red" : "";
  const glyph = SUIT_GLYPH[card.suit];
  const rank = formatRank(card.rank);
  return `<div class="card mini${red}"><span class="corner tl"><b>${rank}</b><i>${glyph}</i></span><span class="mini-suit">${glyph}</span></div>`;
}

function fan(cards: string): string {
  if (!cards.trim()) return "";
  const sorted = sortHand(parseCards(cards));
  return `<div class="lesson-fan">${sorted.map(face).join("")}</div>`;
}

function stepHands(lang: Lang, step: StoryStep): string {
  if (step.hands?.length) {
    return step.hands.map((hand) => `<p class="who">${textOf(lang, hand.who)}</p>${fan(hand.cards)}`).join("");
  }
  return fan(step.cards);
}

function textOf(lang: Lang, value: Text): string {
  return value[lang];
}

export function tutorialOverlay(model: Model): string {
  const lang = model.lang;
  const text = copy(lang);
  const list = activeLessons(model.track);
  const lesson = list[model.lesson] ?? list[0]!;
  const pages = pageCount(lesson);
  const page = lesson.kind === "story" ? Math.min(model.storyStep, pages - 1) : 0;
  const total = list.length;
  const levelName = lesson.kind === "story" && lesson.level ? `${LEVEL_NAME[lang][lesson.level]} · ` : "";
  const progress = lang === "zh"
    ? `${levelName}第 ${model.lesson + 1} 课，共 ${total} 课`
    : `${levelName}Lesson ${model.lesson + 1} of ${total}`;
  let body = "";
  if (lesson.kind === "quiz") {
    const picked = model.pick;
    const choices = lesson.choices
      .map((choice) => {
        const state = !picked ? "" : choice.correct ? " right" : choice.id === picked ? " wrong" : "";
        return `<button type="button" class="choice${state}" data-action="lesson-choice" data-choice="${choice.id}" ${picked ? "disabled" : ""}>${textOf(lang, choice.label)}</button>`;
      })
      .join("");
    const reveal = picked ? `<p class="why">${textOf(lang, lesson.why)}</p>` : "";
    body = `${lesson.hands.map((hand) => `<p class="who">${textOf(lang, hand.who)}</p>${fan(hand.cards)}`).join("")}
      <div class="choices">${choices}</div>
      ${reveal}`;
  } else {
    const step = lesson.steps[Math.min(model.storyStep, lesson.steps.length - 1)]!;
    const auction = step.auction ? `<p class="auction-so-far">${textOf(lang, step.auction)}</p>` : "";
    body = `<p>${textOf(lang, lesson.intro)}</p>
      <p class="who">${textOf(lang, step.who)}${step.call ? ` · ${step.call}` : ""}</p>
      ${auction}
      ${stepHands(lang, step)}
      <p class="why">${textOf(lang, step.text)}</p>`;
  }
  const pageLabel = lang === "zh" ? `第 ${page + 1} 页，共 ${pages} 页` : `Page ${page + 1} of ${pages}`;
  const dim = (off: boolean) => (off ? "disabled" : "");
  return `<div class="overlay" data-action="close-tutorial">
    <article class="sheet rules lesson" data-action="noop">
      <header class="lesson-head">
        <p class="eyebrow">${progress}</p>
        <h2>${textOf(lang, lesson.title)}</h2>
        <p class="point-scale">${lang === "zh" ? "每张牌的点数" : "Points for each card"} <b>A 4</b> · <b>K 3</b> · <b>Q 2</b> · <b>J 1</b> · <span>${lang === "zh" ? "10 到 2 都是 0" : "10 down to 2 are 0"}</span></p>
      </header>
      <div class="lesson-scroll">
        <p>${lesson.kind === "quiz" ? textOf(lang, lesson.setup) : ""}</p>
        ${body}
        <p class="step-count">${pageLabel}</p>
      </div>
      <div class="sheet-actions">
        <button type="button" data-action="page-prev" ${dim(pages <= 1 || page === 0)}>${lang === "zh" ? "上一页" : "Previous page"}</button>
        <button type="button" data-action="page-next" ${dim(pages <= 1 || page >= pages - 1)}>${lang === "zh" ? "下一页" : "Next page"}</button>
        <button type="button" data-action="lesson-prev" ${dim(model.lesson === 0)}>${lang === "zh" ? "上一课" : "Previous lesson"}</button>
        <button type="button" data-action="lesson-next" ${dim(model.lesson >= total - 1)}>${lang === "zh" ? "下一课" : "Next lesson"}</button>
        <button type="button" data-action="close-tutorial">${text.backToTable}</button>
      </div>
    </article>
  </div>`;
}
