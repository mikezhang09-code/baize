import type { Lesson } from "./tutorial";

/** Worked card-play examples. Each page shows declarer and dummy together. */
export const PLAY_LESSONS: Lesson[] = [
  {
    kind: "story",
    id: "cash-winners",
    level: "basic",
    title: { en: "Cash the tricks you already have", zh: "先拿已经能拿的墩" },
    intro: {
      en: "Beginner. The contract is 3NT by South. Both hands are face up. Count sure winners before you play a card.",
      zh: "初级。定约是南打 3NT。明手和庄家都摊开。出第一张牌之前，先数必赢的墩。",
    },
    steps: [
      {
        who: { en: "Count the top cards", zh: "数顶张" },
        cards: "",
        hands: [
          { who: { en: "Dummy · North", zh: "明手 · 北" }, cards: "QS JS 3S KH QH 2H AD 5D 4D 8C 5C 3C 2C" },
          { who: { en: "Declarer · South", zh: "庄家 · 南" }, cards: "AS KS 2S AH 5H 4H KD QD 3D AC 7C 6C 4C" },
        ],
        call: "3NT",
        auction: { en: "Need 9 tricks", zh: "需要 9 墩" },
        text: {
          en: "Spades: ace, king and queen are all in the two hands, three sure tricks. Hearts the same, three. Diamonds the same, three. Clubs: only the ace is sure, one. That is 3+3+3+1 = 10 winners, and the contract needs 9.",
          zh: "黑桃：A、K、Q 都在这两手牌里，必拿 3 墩。红心同样 3 墩。方块同样 3 墩。梅花只有 A 是稳的，1 墩。一共 3+3+3+1 = 10 个赢墩，定约只要 9 墩。",
        },
      },
      {
        who: { en: "The plan", zh: "计划" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "QS JS 3S KH QH 2H AD 5D 4D 8C 5C 3C 2C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "AS KS 2S AH 5H 4H KD QD 3D AC 7C 6C 4C" },
        ],
        call: "Cash",
        text: {
          en: "Do not look for a club finesse and do not give up the lead. Win the opening lead, then cash the ace, king and queen of spades, hearts and diamonds. The contract is already safe. The extra club tricks can wait, or be lost.",
          zh: "不要去飞梅花，也不要把出牌权交出去。首攻赢下来之后，把黑桃、红心、方块的 A、K、Q 都拿掉。定约已经够了。梅花多出来的墩可以先放着，丢了也没关系。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "draw-trump",
    level: "basic",
    title: { en: "Draw trumps first", zh: "先清将" },
    intro: {
      en: "Beginner. The contract is 4♠ by South. A side-suit winner is not safe while the opponents still have trumps.",
      zh: "初级。定约是南打 4♠。对手手里还有将牌时，边花的赢墩并不安全。",
    },
    steps: [
      {
        who: { en: "See the trump suit", zh: "先看将牌" },
        cards: "",
        hands: [
          { who: { en: "Dummy · three small trumps", zh: "明手 · 三张小将牌" }, cards: "9S 8S 3S AH KH 2H 7D 4D 3D QC JC 9C 5C" },
          { who: { en: "Declarer · AKQJ4 of spades", zh: "庄家 · 黑桃 AKQJ4" }, cards: "AS KS QS JS 4S 7H 3H AD 8D 5D KC 6C 2C" },
        ],
        call: "4♠",
        text: {
          en: "The two hands hold eight spades: AKQJ4 opposite 983. Five spades are still out. Hearts are ace-king opposite two small. If you cash the hearts before drawing trumps, a defender who is void can ruff one.",
          zh: "两手牌一共八张黑桃：AKQJ4 对 983。外面还有五张。红心是 AK 对两张小牌。如果先拿红心、后清将，缺门的防守方就能将吃掉一墩。",
        },
      },
      {
        who: { en: "Draw, then cash", zh: "先清，再拿" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "9S 8S 3S AH KH 2H 7D 4D 3D QC JC 9C 5C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "AS KS QS JS 4S 7H 3H AD 8D 5D KC 6C 2C" },
        ],
        call: "A, K, Q of spades",
        text: {
          en: "Play the ace, king and queen of spades. That is three rounds. The jack is then the highest trump left, so the suit is safe. Only after that do you cash the ace and king of hearts. Four spades needs ten tricks. Drawing trumps does not give a trick away. Playing a side suit too early does.",
          zh: "先打黑桃 A、K、Q，一共三轮。之后 J 是外面最大的将牌，这门花色就安全了。然后再拿红心 A、K。4♠ 要 10 墩。清将本身不丢墩，过早打边花才会丢。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "finesse",
    level: "middle",
    title: { en: "The finesse", zh: "飞牌" },
    intro: {
      en: "Intermediate. Lead toward the ace-queen. The hand that plays last decides whether to play the queen.",
      zh: "中级。朝着 AQ 出牌。后出的那一手才决定上不上 Q。",
    },
    steps: [
      {
        who: { en: "The tenace is in dummy", zh: "大牌组合在明手" },
        cards: "",
        hands: [
          { who: { en: "Dummy · ♠ A Q 5", zh: "明手 · 黑桃 A Q 5" }, cards: "AS QS 5S 7H 4H 2H KD 8D 3D AC 9C 6C 3C" },
          { who: { en: "Declarer · ♠ 8 4 2", zh: "庄家 · 黑桃 8 4 2" }, cards: "8S 4S 2S AH KH 3H AD 6D 4D KC 7C 5C 2C" },
        ],
        call: "3NT",
        text: {
          en: "Dummy has the ace and queen of spades, with one small card. Declarer has three small spades and no king. The king is one of the cards you do not hold. You cannot lead the queen from dummy: the next player plays after you and covers or ducks with full information.",
          zh: "明手有黑桃 A 和 Q，还有一张小牌。庄家是三张小黑桃，没有 K。K 在你看不见的牌里。不能从明手先出 Q：下一家在你之后出牌，看得最清楚。",
        },
      },
      {
        who: { en: "Lead toward the queen", zh: "朝着 Q 出" },
        cards: "",
        hands: [
          { who: { en: "West plays before dummy", zh: "西在明手之前出牌" }, cards: "KS", sample: true },
          { who: { en: "Dummy plays the queen if the king has not appeared", zh: "K 没出现，明手放 Q" }, cards: "AS QS 5S 7H 4H 2H KD 8D 3D AC 9C 6C 3C" },
          { who: { en: "Declarer leads a small spade", zh: "庄家出一张小黑桃" }, cards: "8S 4S 2S AH KH 3H AD 6D 4D KC 7C 5C 2C" },
        ],
        call: "Low toward AQ",
        text: {
          en: "Lead the 2 of spades from the closed hand. West, who plays before dummy, has the king in this layout and plays low. Dummy then plays the queen, and it wins. If West plays the king, you take the ace. If the king were on your right, the queen would lose. That is the finesse: it wins when the king is in front of the ace-queen.",
          zh: "从庄家那一手出黑桃 2。这一副牌里 K 在西家，西在明手之前出牌，如果跟小牌，明手就放 Q，Q 赢。西如果出 K，你再拿 A。如果 K 在你的右边，Q 就会输。这就是飞牌：K 在 AQ 前面，飞牌成功。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "hold-up",
    level: "middle",
    title: { en: "Hold up the ace", zh: "忍让 A" },
    intro: {
      en: "Intermediate. The contract is 3NT. The opponents lead their long suit. Do not win the ace at once.",
      zh: "中级。定约是 3NT。对手攻出他们的长套。A 不要第一轮就拿。",
    },
    steps: [
      {
        who: { en: "The heart suit", zh: "红心这一门" },
        cards: "",
        hands: [
          { who: { en: "West leads from K Q J 10 9", zh: "西从 K Q J 10 9 攻出" }, cards: "KH QH JH TH 9H", sample: true },
          { who: { en: "Dummy · 8 3", zh: "明手 · 8 3" }, cards: "8H 3H AS JS 4S KD 9D 3D KC 9C 7C 5C 4C" },
          { who: { en: "Declarer · A 5 4", zh: "庄家 · A 5 4" }, cards: "AH 5H 4H KS 7S 2S 8S QD JD 8D AC 6C 3C" },
        ],
        call: "3NT",
        text: {
          en: "West leads the king of hearts. Dummy has two small hearts. Declarer has the ace and two small. If you win the ace now, West still has four hearts. When West gets the lead again, those hearts cash.",
          zh: "西攻出红心 K。明手是两张小红心。庄家有 A 和两张小牌。如果现在就拿 A，西手里还剩四张红心。西再拿到出牌权，那些红心就都能拿。",
        },
      },
      {
        who: { en: "Win the third round", zh: "第三轮再拿" },
        cards: "",
        hands: [
          { who: { en: "East’s hearts are gone after three rounds", zh: "三轮之后东的红心打完了" }, cards: "7H 6H 2H", sample: true },
          { who: { en: "Dummy", zh: "明手" }, cards: "8H 3H AS JS 4S KD 9D 3D KC 9C 7C 5C 4C" },
          { who: { en: "Declarer still has the ace", zh: "庄家仍握着 A" }, cards: "AH 5H 4H KS 7S 2S 8S QD JD 8D AC 6C 3C" },
        ],
        call: "Duck, duck, ace",
        text: {
          en: "Play low from both hands on the first heart. Play low again on the second. Win the ace on the third. East followed three times and has no heart left. If you later lose a trick to East, East cannot return a heart. West still has hearts, but West may never get the lead. That is the hold-up.",
          zh: "第一轮红心，两手都出小牌。第二轮再出小牌。第三轮才拿 A。东跟了三轮，红心已经没有了。以后如果输一墩给东，东也送不回红心。西手里还有红心，可是西可能再也拿不到出牌权。这就是忍让。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "ruff-loser",
    level: "advanced",
    title: { en: "Ruff a loser in the short hand", zh: "在短将的一手将吃输墩" },
    intro: {
      en: "Advanced. Ruffing in the hand that started with fewer trumps can create an extra trick. Ruffing in the long trump hand usually does not.",
      zh: "高级。在将牌较少的那一手将吃，可以多出一墩。在长将的那一手将吃，通常并不多墩。",
    },
    steps: [
      {
        who: { en: "Dummy has one diamond", zh: "明手只有一张方块" },
        cards: "",
        hands: [
          { who: { en: "Dummy · one diamond, three trumps", zh: "明手 · 一张方块，三张将牌" }, cards: "6H 4H 3H AS KS QS 7D 9C 8C 6C 5C 4C 2C" },
          { who: { en: "Declarer · A K 4 of diamonds, six trumps", zh: "庄家 · 方块 A K 4，六张将牌" }, cards: "AH KH QH JH 9H 2H 8S 5S AD KD 4D 7C 3C" },
        ],
        call: "4♥",
        text: {
          en: "Hearts are trumps. Declarer has six, dummy has three, so dummy is the short trump hand. Declarer also has ace, king and the 4 of diamonds. Dummy has a singleton diamond. The 4 of diamonds is a loser if you play it in the long hand. It is a winner if dummy ruffs it.",
          zh: "红心是将牌。庄家六张，明手三张，明手是短将的一手。庄家还有方块 A、K 和 4。明手是方块单张。方块 4 如果在长将这手打掉，就是输墩；如果让明手将吃，就变成赢墩。",
        },
      },
      {
        who: { en: "Ace, king, then ruff", zh: "先 A、K，再将吃" },
        cards: "",
        hands: [
          { who: { en: "Dummy ruffs the third diamond", zh: "明手将吃第三轮方块" }, cards: "6H 4H 3H AS KS QS 7D 9C 8C 6C 5C 4C 2C" },
          { who: { en: "Declarer keeps the long trumps", zh: "庄家留着长将" }, cards: "AH KH QH JH 9H 2H 8S 5S AD KD 4D 7C 3C" },
        ],
        call: "Ruff in dummy",
        text: {
          en: "Cash the ace and king of diamonds. Lead the 4 and ruff it with one of dummy’s hearts. That heart scores a trick it could not have scored by drawing trumps. Do not ruff anything in the South hand: South already has the long trumps, and using one of them to ruff does not add a trick.",
          zh: "先拿方块 A 和 K。再出 4，用明手的一张红心将吃。这张将牌本来清将时不一定单独成墩，将吃之后就多了一墩。不要在南家将吃：南已经是长将，用自己的将牌去将吃，并不会多墩。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "crossruff",
    level: "advanced",
    title: { en: "The crossruff", zh: "交叉将吃" },
    intro: {
      en: "Advanced. Each hand is short in a different suit. Trump separately, back and forth, instead of drawing trumps.",
      zh: "高级。两手牌各缺一门不同的花色。不要先清将，而是来回将吃。",
    },
    steps: [
      {
        who: { en: "Two different singletons", zh: "两门不同的单张" },
        cards: "",
        hands: [
          { who: { en: "Dummy · no diamonds, five clubs", zh: "明手 · 没有方块，五张梅花" }, cards: "QS JS 9S 7S 5S KH 6H 4H AC KC QC JC TC" },
          { who: { en: "Declarer · one club, seven diamonds", zh: "庄家 · 一张梅花，七张方块" }, cards: "AS KS 4S 2S AH AD KD QD 9D 8D 7D 5D 3C" },
        ],
        call: "4♠",
        text: {
          en: "Spades are trumps. Dummy has five spades and no diamonds. Declarer has four spades, seven diamonds and a singleton club. If you draw all the trumps, the long diamonds and clubs become ordinary cards and the ruffs disappear.",
          zh: "黑桃是将牌。明手五张黑桃，没有方块。庄家四张黑桃、七张方块、梅花单张。如果把将牌都清光，长方块和长梅花就只是普通的牌，将吃的墩就没有了。",
        },
      },
      {
        who: { en: "Ruff back and forth", zh: "来回将吃" },
        cards: "",
        hands: [
          { who: { en: "Dummy ruffs diamonds", zh: "明手将吃方块" }, cards: "QS JS 9S 7S 5S KH 6H 4H AC KC QC JC TC" },
          { who: { en: "Declarer ruffs clubs", zh: "庄家将吃梅花" }, cards: "AS KS 4S 2S AH AD KD QD 9D 8D 7D 5D 3C" },
        ],
        call: "Do not draw trumps",
        text: {
          en: "Cash the ace of clubs and ruff a club in the closed hand. Cash the ace of diamonds and ruff a diamond in dummy. Return to hand with a club ruff, and ruff another diamond in dummy. Each ruff is a separate trump trick. Stop when a defender can overruff. This is a crossruff: the two hands never draw each other’s trumps.",
          zh: "拿掉梅花 A，在庄家那一手将吃一张梅花。拿掉方块 A，在明手将吃一张方块。再用梅花将吃回到庄家，再到明手将吃方块。每一次将吃都是单独的一墩将牌。对手能超将吃时就停。这就是交叉将吃：两手牌互不清将。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "unblock",
    level: "basic",
    title: { en: "Unblock the short hand", zh: "先解封短的一手" },
    intro: {
      en: "Beginner. An honour sitting alone in the short hand must be played early, or the long suit is stranded.",
      zh: "初级。大牌单独待在短的那一手时，要早点打掉，否则长套会堵住。",
    },
    steps: [
      {
        who: { en: "The ace is alone", zh: "A 单独在明手" },
        cards: "",
        hands: [
          { who: { en: "Dummy · only the ace of diamonds", zh: "明手 · 方块只有一张 A" }, cards: "AD 8S 6S 3S AH 5H 2H KC QC 7C 4C 3C 2C" },
          { who: { en: "Declarer · K Q J 9 5 2", zh: "庄家 · 方块 K Q J 9 5 2" }, cards: "KD QD JD 9D 5D 2D AS KS 4S 7H 4H AC 6C" },
        ],
        call: "3NT",
        text: {
          en: "Dummy has one diamond, the ace. Declarer has king, queen, jack and three more. If you cash the king first, dummy’s ace falls on a later round and the lead is in dummy, with the rest of the diamonds stuck in the closed hand.",
          zh: "明手的方块只有一张 A。庄家有 K、Q、J 和另外三张。如果先从庄家出 K，明手的 A 会在后面一轮掉下来，出牌权停在明手，剩下的方块却在庄家手里出不来。",
        },
      },
      {
        who: { en: "Ace first", zh: "先打 A" },
        cards: "",
        hands: [
          { who: { en: "Play the ace while it is still alone", zh: "A 还单独在的时候先打掉" }, cards: "AD 8S 6S 3S AH 5H 2H KC QC 7C 4C 3C 2C" },
          { who: { en: "Then cash the long suit from hand", zh: "再从庄家连续拿长套" }, cards: "KD QD JD 9D 5D 2D AS KS 4S 7H 4H AC 6C" },
        ],
        call: "Ace, then king",
        text: {
          en: "Use a side suit to reach dummy and play the ace of diamonds at once. A small diamond comes back to the king. Now the queen and jack cash in the closed hand. The short honour was unblocked. The same idea applies whenever the short hand holds a high card the long hand needs to get out of the way.",
          zh: "用别的花色先走到明手，立刻打掉方块 A。一张小方块回到庄家的 K。然后 Q 和 J 就能在庄家手里连续拿。短的那张大牌被解封了。短的一手握着长套需要让开的大牌时，都是这个道理。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "toward-king",
    level: "basic",
    title: { en: "Lead toward an honour", zh: "朝着大牌出" },
    intro: {
      en: "Beginner. A king opposite small cards scores more often if you lead toward it, not away from it.",
      zh: "初级。K 对面是小牌时，要朝着 K 出，不要从 K 自己先出。",
    },
    steps: [
      {
        who: { en: "Do not lead the king", zh: "不要先出 K" },
        cards: "",
        hands: [
          { who: { en: "Dummy · ♥ K 7 2", zh: "明手 · 红心 K 7 2" }, cards: "KH 7H 2H AS 6S 3S QD 8D 4D AC 9C 5C 3C" },
          { who: { en: "Declarer · ♥ 8 5 4", zh: "庄家 · 红心 8 5 4" }, cards: "8H 5H 4H KS QS 2S AD 6D 3D KC 7C 4C 2C" },
        ],
        call: "3NT",
        text: {
          en: "The king is in dummy. Declarer has only small hearts. If you lead the king, the next player plays after it and can take the ace for nothing. The king has been led into the ace.",
          zh: "K 在明手。庄家只有小红心。如果先出 K，下一家在 K 之后出牌，可以用 A 白白吃掉。K 是自己送到 A 前面去的。",
        },
      },
      {
        who: { en: "Small from hand", zh: "从庄家出小牌" },
        cards: "",
        hands: [
          { who: { en: "West has the ace and must play first", zh: "西有 A，必须先出" }, cards: "AH", sample: true },
          { who: { en: "Dummy plays the king if the ace stays hidden", zh: "A 没出来，明手再放 K" }, cards: "KH 7H 2H AS 6S 3S QD 8D 4D AC 9C 5C 3C" },
          { who: { en: "Declarer leads the 4", zh: "庄家出 4" }, cards: "8H 5H 4H KS QS 2S AD 6D 3D KC 7C 4C 2C" },
        ],
        call: "Toward the king",
        text: {
          en: "Lead the 4 from the closed hand. West, sitting in front of the king, has to play before dummy. If West plays the ace, your king is now good. If West plays low, you play the king and it wins whenever the ace is on your left. Leading toward an honour gives that honour a chance. Leading the honour itself gives the chance away.",
          zh: "从庄家出红心 4。坐在 K 前面的西必须在明手之前出牌。西如果出 A，你的 K 以后就是大牌。西如果出小牌，你放 K，只要 A 在左边，K 就赢。朝着大牌出，是给它机会。自己先出大牌，是把机会让掉。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "duck-suit",
    level: "basic",
    title: { en: "Give up one trick to set up a suit", zh: "先送一墩，树立长套" },
    intro: {
      en: "Beginner. King, queen and length do not all cash at once when a higher card is still out. Duck one round.",
      zh: "初级。外面还有比你大的牌时，K、Q 和长套不能立刻全拿。先送一轮。",
    },
    steps: [
      {
        who: { en: "Clubs are not ready", zh: "梅花还不能连续拿" },
        cards: "",
        hands: [
          { who: { en: "Dummy · K Q 8 5 2", zh: "明手 · 梅花 K Q 8 5 2" }, cards: "KC QC 8C 5C 2C AS 7S 4S AH 6H 9D 4D 7D" },
          { who: { en: "Declarer · 9 6 3", zh: "庄家 · 梅花 9 6 3" }, cards: "9C 6C 3C KS JS 8S 5H 2H KD JD 8D 5D 2D" },
        ],
        call: "3NT",
        text: {
          en: "Dummy has king, queen and three small clubs. The ace is outside. If you play the king and queen at once, the ace takes one of them and you have not gained length. You still have small clubs left and no trick in the suit.",
          zh: "明手有梅花 K、Q 和三张小牌。A 在外面。如果立刻打 K 和 Q，A 吃掉其中一张，长套并没有立起来。你手里还剩小梅花，这门花色一墩都没挣到。",
        },
      },
      {
        who: { en: "Duck the first round", zh: "第一轮放掉" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "KC QC 8C 5C 2C AS 7S 4S AH 6H 9D 4D 7D" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "9C 6C 3C KS JS 8S 5H 2H KD JD 8D 5D 2D" },
        ],
        call: "Lose one, win four",
        text: {
          en: "Lead a club and play low from both hands. They take the ace. Later, the king and queen are both high, and the two long clubs are good too. You lost one trick and established four. In notrump that is often the whole contract.",
          zh: "出梅花，两手都出小牌，让他们拿 A。之后 K 和 Q 都是大牌，两张长梅花也是赢墩。你送了 1 墩，立起了 4 墩。无将里，这一门常常就是整个定约。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "entries",
    level: "basic",
    title: { en: "Save the entry", zh: "留好进手张" },
    intro: {
      en: "Beginner. A long suit in dummy is useless if you cannot get there after it is established.",
      zh: "初级。明手的长套立住了也没用，如果你到时候走不回去。",
    },
    steps: [
      {
        who: { en: "One way into dummy", zh: "进明手只有一条路" },
        cards: "",
        hands: [
          { who: { en: "Dummy · diamonds K Q J 9 5, spade ace", zh: "明手 · 方块 K Q J 9 5，黑桃 A" }, cards: "KD QD JD 9D 5D AS 4S 2S 7H 4H 8C 6C 3C" },
          { who: { en: "Declarer · three small diamonds", zh: "庄家 · 三张小方块" }, cards: "8D 6D 3D KS QS 7S AH KH 5H 2H KC 4C 2C" },
        ],
        call: "3NT",
        text: {
          en: "The diamond winners live in dummy. The only side entry to dummy is the ace of spades. The ace of diamonds is outside and must be knocked out. If you cash the spade ace first, just because it is a winner, you have spent the entry before the diamonds are ready.",
          zh: "方块的赢墩在明手。进明手的边花入口只有黑桃 A。方块 A 在外面，还要先打掉。如果因为黑桃 A 是赢墩就先拿掉，方块还没立住，入口已经用完了。",
        },
      },
      {
        who: { en: "Knock out, then cross", zh: "先打掉大牌，再过牌" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "KD QD JD 9D 5D AS 4S 2S 7H 4H 8C 6C 3C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "8D 6D 3D KS QS 7S AH KH 5H 2H KC 4C 2C" },
        ],
        call: "Entry last",
        text: {
          en: "Lead a diamond from hand and duck their ace. When you win the return in the closed hand, play a spade to the ace. Now the king, queen and jack of diamonds cash. The entry was saved until the suit was good. An entry used too early is an entry you do not have.",
          zh: "从庄家出方块，让他们拿 A。你在庄家这手赢回出牌权之后，再出黑桃到 A。然后方块 K、Q、J 才能拿。入口要留到花色立住以后再用。太早用掉的入口，就等于没有入口。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "opening-lead",
    level: "basic",
    title: { en: "Choose the opening lead", zh: "选择首攻" },
    intro: {
      en: "Beginner, for the defence. Dummy is not visible yet. The lead comes from your own thirteen cards.",
      zh: "初级，给防守方。明手还没摊开。首攻只能根据你自己的十三张牌来选。",
    },
    steps: [
      {
        who: { en: "Against notrump, fourth best", zh: "对无将，出第四张" },
        cards: "",
        hands: [
          { who: { en: "West · five hearts, no sequence", zh: "西 · 五张红心，没有连张" }, cards: "KS QH JH TH 4H 2H 6D 3D AC 9C 7C 5C 2C" },
        ],
        call: "Lead the ♥4",
        text: {
          en: "The contract is 3NT. Your longest suit is hearts, five cards, and the honours are not touching: queen, jack, ten, then a gap. Lead the fourth best, the 4. Partner can estimate how many you have. Do not lead the king of spades: it is alone, and the ace may be sitting over it.",
          zh: "定约是 3NT。你最长的花色是红心，五张，大牌并不相连：Q、J、10，后面有空档。出第四张，也就是 4。同伴能估计你有几张。不要出单张黑桃 K，A 可能正好在它上面。",
        },
      },
      {
        who: { en: "Top of a sequence", zh: "连张出最大的" },
        cards: "",
        hands: [
          { who: { en: "West · K Q J 9 3 of hearts", zh: "西 · 红心 K Q J 9 3" }, cards: "KH QH JH 9H 3H AS 6S 4S 8D 5D 2D 7C 4C" },
        ],
        call: "Lead the ♥K",
        text: {
          en: "King, queen and jack are touching. Lead the king, the top of the sequence. It does not give a trick away: if the ace takes it, the queen and jack become good. Against a suit contract the same rule holds for king-queen, queen-jack and jack-ten. A broken holding such as K J 10 is not a sequence. Do not lead the king from that.",
          zh: "K、Q、J 是相连的。出最大的 K。这不送墩：A 如果吃掉 K，Q 和 J 就变成大牌。有将定约里，KQ、QJ、J10 也是同样出最大的一张。KJ10 这种中间有空的，不是连张，不要出 K。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "aqj",
    level: "middle",
    title: { en: "Finesse twice", zh: "飞两次" },
    intro: {
      en: "Intermediate. Ace, queen and jack opposite small cards can pick up the king if you lead toward them twice.",
      zh: "中级。AQJ 对面是小牌时，朝着它们出两次，可以把 K 抓下来。",
    },
    steps: [
      {
        who: { en: "Do not cash the ace", zh: "不要先拿 A" },
        cards: "",
        hands: [
          { who: { en: "Dummy · ♠ A Q J", zh: "明手 · 黑桃 A Q J" }, cards: "AS QS JS 7H 4H 2H KD 8D 3D AC 9C 6C 3C" },
          { who: { en: "Declarer · ♠ 8 4 2", zh: "庄家 · 黑桃 8 4 2" }, cards: "8S 4S 2S AH KH 3H AD 6D 4D KC 7C 5C 2C" },
        ],
        call: "3NT",
        text: {
          en: "Cashing the ace picks up the king only when the king is singleton. Most of the time the king is guarded. Leading the queen from dummy lets the next player cover or duck after seeing it. You want West to play before the tenace.",
          zh: "先拿 A，只有 K 恰好是单张时才抓得到。多数时候 K 旁边还有小牌。从明手先出 Q，下一家看完再决定盖不盖。你要让西在这组大牌之前出牌。",
        },
      },
      {
        who: { en: "Low, then low again", zh: "出小，再出小" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "AS QS JS 7H 4H 2H KD 8D 3D AC 9C 6C 3C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "8S 4S 2S AH KH 3H AD 6D 4D KC 7C 5C 2C" },
        ],
        call: "Two finesses",
        text: {
          en: "Lead the 2. If West plays low, play the jack. When you get back to the closed hand, lead the 4 and play the queen if the king still has not appeared. Two finesses pick up king-third on your left. If the king appears on either round, take the ace. One finesse is not enough when the king has two guards.",
          zh: "先出 2。西如果出小牌，明手放 J。回到庄家后再出 4，K 还没出现就放 Q。飞两次，可以把左边的 K 和两张小牌抓下来。任何一轮 K 出来了，就拿 A。K 旁边有两张保护牌时，只飞一次不够。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "pitch-loser",
    level: "middle",
    title: { en: "Throw a loser on a winner", zh: "用赢墩垫掉输墩" },
    intro: {
      en: "Intermediate. A suit that is already good can do more than score tricks. It can discard a loser from the other hand.",
      zh: "中级。已经立住的花色不只是拿墩，还可以给另一手垫掉输墩。",
    },
    steps: [
      {
        who: { en: "A club loser, a spade winner", zh: "梅花有输墩，黑桃有赢墩" },
        cards: "",
        hands: [
          { who: { en: "Dummy · spades already good", zh: "明手 · 黑桃已经是大牌" }, cards: "AS KS QS JS 9S 5H 2H 7D 4D 8C 6C 3C 2C" },
          { who: { en: "Declarer · a club that can be thrown", zh: "庄家 · 一张可以垫掉的梅花" }, cards: "7S 4S AH KH 8H 3H AD KD 5D 9D AC 7C 4C" },
        ],
        call: "4♥",
        text: {
          en: "Hearts are trumps and they can be drawn. Clubs are ace opposite four small, so declarer has a club loser. Dummy’s spades are ace through the 9, and declarer has two small spades. Those spade winners are not just tricks. They are parking spaces.",
          zh: "红心是将牌，可以清掉。梅花是 A 对四张小牌，庄家有梅花输墩。明手的黑桃从 A 到 9 都是大牌，庄家有两张小黑桃。这些黑桃赢墩不只是墩，还是垫牌的位置。",
        },
      },
      {
        who: { en: "Cash spades, throw the club", zh: "拿黑桃，垫梅花" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "AS KS QS JS 9S 5H 2H 7D 4D 8C 6C 3C 2C" },
          { who: { en: "Declarer discards a club", zh: "庄家垫掉梅花" }, cards: "7S 4S AH KH 8H 3H AD KD 5D 9D AC 7C 4C" },
        ],
        call: "Discard",
        text: {
          en: "Draw trumps, ending in dummy. Cash the spades. On the third spade, declarer has no more spades and throws the 4 of clubs. The club loser never has to be played. Discarding a loser on a winner is free. Ruffing that same loser would have spent a trump you may still need.",
          zh: "清将，最后停在明手。拿黑桃。打到第三轮黑桃时，庄家已经没有黑桃，垫掉梅花 4。这个梅花输墩就不用再打了。用赢墩垫输墩是白捡的。如果改成将吃这张输牌，会用掉一张可能还需要的将牌。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "ruff-first",
    level: "middle",
    title: { en: "Sometimes do not draw trumps yet", zh: "有时先不要清将" },
    intro: {
      en: "Intermediate. The beginner rule is to draw trumps. The exception is a ruff you still need in the short trump hand.",
      zh: "中级。初级的规矩是先清将。例外是：短将的那一手还要靠将吃才能做够墩。",
    },
    steps: [
      {
        who: { en: "Dummy’s trump must be kept", zh: "明手的将牌要留着" },
        cards: "",
        hands: [
          { who: { en: "Dummy · one heart, four trumps", zh: "明手 · 一张红心，四张将牌" }, cards: "5H AS KS 4S 7D 4D 2D AC KC 8C 6C 3C 2C" },
          { who: { en: "Declarer · six hearts, two trumps", zh: "庄家 · 六张红心，两张将牌" }, cards: "AH KH QH JH 9H 2H 8S 6S AD 8D 5D 7C 4C" },
        ],
        call: "4♠",
        text: {
          en: "Spades are trumps. Dummy has four, including the ace and king, and a singleton heart. Declarer has six hearts. If you play ace, king and another spade, dummy has no trump left. The heart loser can no longer be ruffed.",
          zh: "黑桃是将牌。明手有四张，包括 A 和 K，还有红心单张。庄家有六张红心。如果你打掉黑桃 A、K 再出一张，明手就没有将牌了。红心输墩也就不能再将吃。",
        },
      },
      {
        who: { en: "Ruff, then draw", zh: "先将吃，再清将" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "5H AS KS 4S 7D 4D 2D AC KC 8C 6C 3C 2C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "AH KH QH JH 9H 2H 8S 6S AD 8D 5D 7C 4C" },
        ],
        call: "Heart ruff first",
        text: {
          en: "Cash the ace of hearts, cross to dummy with a club, and ruff a heart with a small spade. That is the extra trick. Then cash the ace and king of spades and draw the rest. The exception is narrow: postpone trumps only for a ruff you would otherwise lose. After the ruff, go back to drawing them.",
          zh: "先拿红心 A，用梅花走到明手，再用一张小黑桃将吃一张红心。这就是多出来的一墩。然后拿黑桃 A、K，把其余将牌清掉。例外很窄：只为了那次否则会丢掉的将吃，才推迟清将。将吃完了，还是要回去清将。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "second-hand",
    level: "middle",
    title: { en: "Second hand low", zh: "第二家出小" },
    intro: {
      en: "Intermediate, for the defence. When you play second to a trick, a high card played early often helps declarer.",
      zh: "中级，给防守方。你是第二家时，太早出大牌常常是在帮庄家。",
    },
    steps: [
      {
        who: { en: "The ace can wait", zh: "A 可以等" },
        cards: "",
        hands: [
          { who: { en: "West leads the 3", zh: "西攻出 3" }, cards: "3S", sample: true },
          { who: { en: "You · East, playing second", zh: "你是东，第二家出牌" }, cards: "AS 7S 4S KH 6H 3H QD 8D 5D AC 9C 6C 2C" },
        ],
        call: "Play low",
        text: {
          en: "Dummy, playing third, has the king and queen of this suit. If you play the ace now, dummy’s king and queen both become good. Play the 4. Let declarer use an honour. Your ace still captures something later, or it stays behind dummy’s honour.",
          zh: "第三家出牌的明手有这门花色的 K 和 Q。你现在出 A，明手的 K 和 Q 就都变成大牌。出 4。让庄家自己用掉一张大牌。你的 A 以后仍能吃到东西，或者留在明手那张大牌的后面。",
        },
      },
      {
        who: { en: "Third hand plays high", zh: "第三家出大" },
        cards: "",
        hands: [
          { who: { en: "Partner led low", zh: "同伴出了小牌" }, cards: "5D", sample: true },
          { who: { en: "You · East, now third hand", zh: "你是东，这次是第三家" }, cards: "AD JD 9D 2S 8S 6S KH 4H 3H QC 7C 4C 3C" },
        ],
        call: "Play the jack",
        text: {
          en: "Partner led a small diamond and dummy played low. You are third hand. Play the jack, the cheaper card that can win the trick. Saving the ace looks careful and gives the trick to declarer. Third hand plays high. Second hand played low on the previous page. The seat at the table decides which rule it is.",
          zh: "同伴出了小方块，明手也出了小牌。你是第三家。出 J，用最小的、可能赢这一墩的牌。把 A 留着看起来小心，这一墩却送给了庄家。第三家出大。上一页第二家出小。坐在第几家，就用哪一条。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "cover",
    level: "middle",
    title: { en: "Cover an honour, or do not", zh: "盖牌，或者不盖" },
    intro: {
      en: "Intermediate. Cover an honour only when the cover can promote a card for your side. If both honours are in dummy, covering does nothing.",
      zh: "中级。只有盖了能帮自己这边升出一张大牌时，才盖。如果两张大牌都在明手，盖了也没有用。",
    },
    steps: [
      {
        who: { en: "Cover the queen", zh: "盖住 Q" },
        cards: "",
        hands: [
          { who: { en: "Dummy leads the queen", zh: "明手出 Q" }, cards: "QS", sample: true },
          { who: { en: "You · East, with the king", zh: "你是东，握有 K" }, cards: "KS 8S 5S AH 7H 4H JD 9D 3D KC 7C 4C 2C" },
        ],
        call: "Play the king",
        text: {
          en: "Dummy leads the queen and does not also hold the jack. Cover with the king. Declarer may take the ace, but partner’s jack, or your ten, can become high. You cover to promote a card, not to win this trick.",
          zh: "明手出 Q，而且明手并没有 J。用 K 盖上。庄家也许会拿 A，可是同伴的 J，或者你的 10，就可能升成大牌。盖牌是为了升牌，不是为了赢下这一墩。",
        },
      },
      {
        who: { en: "Do not cover", zh: "不要盖" },
        cards: "",
        hands: [
          { who: { en: "Dummy has both the queen and the jack", zh: "明手同时有 Q 和 J" }, cards: "QS JS", sample: true },
          { who: { en: "You · king and two small", zh: "你有 K 和两张小牌" }, cards: "KS 9S 6S AH 4H 2H QD 8D 5D AC 7C 5C 3C" },
        ],
        call: "Play low",
        text: {
          en: "Dummy leads the queen and the jack is beside it. If you cover, declarer wins the ace and the jack is still good. Nothing was promoted for your side. Play low. Let partner cover the second honour if partner has the king. When you can see both touching honours in dummy, do not cover the first one.",
          zh: "明手出 Q，J 就在旁边。你如果盖，庄家拿 A，J 仍然是大牌。你这边什么都没有升出来。出小牌。如果 K 在同伴手里，让同伴去盖第二张。明手里两张相连的大牌你都看得见时，不要盖第一张。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "eight-nine",
    level: "advanced",
    title: { en: "Eight ever, nine never", zh: "八张飞，九张不飞" },
    intro: {
      en: "Advanced. When the queen is missing, the number of trumps you hold decides whether to finesse or to cash the ace and king.",
      zh: "高级。缺 Q 的时候，你有几张将牌，决定了是飞，还是直接拿 A 和 K。",
    },
    steps: [
      {
        who: { en: "Nine cards: cash ace and king", zh: "九张：拿 A 和 K" },
        cards: "",
        hands: [
          { who: { en: "Dummy · A K 8 5 3", zh: "明手 · A K 8 5 3" }, cards: "AS KS 8S 5S 3S 7H 4H 2H QD 6D 9C 6C 3C" },
          { who: { en: "Declarer · 9 7 4 2", zh: "庄家 · 9 7 4 2" }, cards: "9S 7S 4S 2S AH KH 3H AD 5D KC 8C 4C 2C" },
        ],
        call: "Do not finesse",
        text: {
          en: "The two hands have nine spades. The queen is one of the four cards out. With nine cards, play the ace and king. The queen falls often enough that a finesse is the worse chance. Players call this “nine never”: never finesse for the queen with nine cards.",
          zh: "两手牌有九张黑桃。Q 在外面的四张牌里。有九张时，打 A 和 K。Q 掉下来的机会，比飞牌更大。牌手把这叫做“九张不飞”：有九张牌时，不为了 Q 去飞。",
        },
      },
      {
        who: { en: "Eight cards: finesse", zh: "八张：飞牌" },
        cards: "",
        hands: [
          { who: { en: "Dummy · A J 8 4", zh: "明手 · A J 8 4" }, cards: "AS JS 8S 4S 7H 5H 2H QD 6D 3D 9C 6C 3C" },
          { who: { en: "Declarer · K 9 5 3", zh: "庄家 · K 9 5 3" }, cards: "KS 9S 5S 3S AH KH 4H AD 7D 2D KC 5C 2C" },
        ],
        call: "Finesse the jack",
        text: {
          en: "Now there are eight spades, ace-jack opposite the king. Five cards are out, including the queen. Lead toward the ace-jack and play the jack if the queen has not appeared. With eight cards, the finesse is better than cashing ace and king. “Eight ever” means: with eight, do finesse.",
          zh: "现在是八张黑桃，A J 对 K。外面有五张，包括 Q。朝着 AJ 出牌，Q 没出现就放 J。只有八张时，飞牌比拿 A、K 更好。“八张要飞”就是这个意思。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "avoidance",
    level: "advanced",
    title: { en: "Lose the trick to the safe hand", zh: "把输墩输给安全的那一家" },
    intro: {
      en: "Advanced. When one opponent has the long suit, a trick you must lose should be lost to the other opponent.",
      zh: "高级。一家对手有长套时，你必须输的那一墩，要输给另一家。",
    },
    steps: [
      {
        who: { en: "West is the danger hand", zh: "西是危险的一家" },
        cards: "",
        hands: [
          { who: { en: "West’s hearts", zh: "西的红心" }, cards: "KH QH JH TH 9H", sample: true },
          { who: { en: "Dummy · two hearts", zh: "明手 · 两张红心" }, cards: "8H 3H AS 6S 4S KD QD 5D AC QC 7C 4C 2C" },
          { who: { en: "Declarer · A 5 2", zh: "庄家 · A 5 2" }, cards: "AH 5H 2H KS 7S 2S AD 6D 3D KC 9C 6C 3C" },
        ],
        call: "3NT",
        text: {
          en: "West leads a heart from king-queen-jack-ten-nine. You hold up, as in the earlier lesson, and win the ace on the third round. East has no heart left. West is now the only danger. Any trick you lose to West lets the rest of the hearts cash.",
          zh: "西从 KQJ109 攻出红心。你像前面那课一样忍让，第三轮拿 A。东已经没有红心。现在只有西是危险的。任何输给西的墩，都会让剩下的红心被拿光。",
        },
      },
      {
        who: { en: "Make East win the club", zh: "让东拿到梅花" },
        cards: "",
        hands: [
          { who: { en: "East has no heart to return", zh: "东没有红心可以攻回" }, cards: "6H 4H", sample: true },
          { who: { en: "Dummy · A Q of clubs", zh: "明手 · 梅花 A Q" }, cards: "8H 3H AS 6S 4S KD QD 5D AC QC 7C 4C 2C" },
          { who: { en: "Declarer leads toward the queen", zh: "庄家朝着 Q 出" }, cards: "AH 5H 2H KS 7S 2S AD 6D 3D KC 9C 6C 3C" },
        ],
        call: "Finesse into East",
        text: {
          en: "You still need club tricks, and the king is out. Lead a club from the closed hand toward the ace-queen. If East plays the king, it is the safe hand: East has no heart. If you finesse the other way and West wins the king, West cashes hearts and the contract fails. Choose the loser, not only the trick.",
          zh: "梅花的墩你还需要，K 在外面。从庄家出梅花，朝着 AQ。东如果出 K，东是安全的那一家，因为东没有红心。如果你朝另一边飞，让西拿到 K，西就会把红心拿光，定约失败。选的不只是这一墩，而是输给谁。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "elimination",
    level: "advanced",
    title: { en: "Strip the hand and throw them in", zh: "清边花，再投入" },
    intro: {
      en: "Advanced. Remove the safe exits, then give an opponent the lead. Whatever they return helps you.",
      zh: "高级。先拆掉对手安全的出路，再把出牌权交给他们。他们回什么，都对你有利。",
    },
    steps: [
      {
        who: { en: "Trumps and clubs can be eliminated", zh: "将牌和梅花都可以清掉" },
        cards: "",
        hands: [
          { who: { en: "Dummy", zh: "明手" }, cards: "AS 7S 4S 2S AH 5H 8D 4D AC KC QC 6C 3C" },
          { who: { en: "Declarer", zh: "庄家" }, cards: "KS QS JS 9S 5S KH 3H AD QD 6D 7C 4C 2C" },
        ],
        call: "4♠",
        text: {
          en: "Spades are trumps, nine of them, so they can be drawn. Clubs are ace-king-queen opposite three small, so they can be cashed until both of your hands are void. Diamonds are ace-queen opposite two small. You do not want to guess that finesse yourself.",
          zh: "黑桃是将牌，一共九张，可以清掉。梅花是 AKQ 对三张小牌，可以拿到两边都没有梅花。方块是 AQ 对两张小牌。这个飞牌，你不想自己去猜。",
        },
      },
      {
        who: { en: "Exit in hearts", zh: "用红心把出牌权送出去" },
        cards: "",
        hands: [
          { who: { en: "Dummy is void in clubs", zh: "明手已经没有梅花" }, cards: "AS 7S 4S 2S AH 5H 8D 4D AC KC QC 6C 3C" },
          { who: { en: "A heart exit remains", zh: "还留着红心可以送出" }, cards: "KS QS JS 9S 5S KH 3H AD QD 6D 7C 4C 2C" },
        ],
        call: "Throw-in",
        text: {
          en: "Draw trumps. Cash the clubs. Cash the ace and king of hearts and lead the last heart. The defender who wins has no club left and no safe heart. A diamond return is into the ace-queen, so you play the queen and it wins if the king is in front of it. A spade or a club is a ruff and discard: you ruff in one hand and throw the diamond loser from the other. That is an elimination play.",
          zh: "清将。拿光梅花。拿掉红心 A 和 K，再出最后一张红心。赢墩的防守方已经没有梅花，也没有安全的红心。他们如果回方块，就是朝着 AQ 回，K 在前面时 Q 就赢。如果出黑桃或梅花，就是将吃垫牌：你在一手将吃，另一手垫掉方块输墩。这就是投入打法。",
        },
      },
    ],
  },
  {
    kind: "story",
    id: "loser-on-loser",
    level: "advanced",
    title: { en: "Throw a loser on a loser", zh: "输墩垫输墩" },
    intro: {
      en: "Advanced. Ruffing is not always better than discarding. Sometimes you keep a trump by throwing one loser on another.",
      zh: "高级。将吃不一定比垫牌好。有时你用一张输牌垫掉另一张输牌，是为了留下将牌。",
    },
    steps: [
      {
        who: { en: "Dummy has one trump left", zh: "明手只剩一张将牌" },
        cards: "",
        hands: [
          { who: { en: "Dummy · one trump, no heart", zh: "明手 · 一张将牌，没有红心" }, cards: "5S AH KH QH 6D 4D 2D AC KC 8C 6C 3C 2C" },
          { who: { en: "Declarer · heart losers and the long trumps", zh: "庄家 · 有红心输墩，也有长将" }, cards: "AS KS QS JS 9S 8H 4H 3H AD 7D 5D 7C 4C" },
        ],
        call: "4♠",
        text: {
          en: "Trumps are drawn except for one small spade in dummy and the long spades in your hand. A heart is led and dummy has none. If you ruff with dummy’s last spade, a defender with a higher trump can overruff, and you have also lost the trump you needed to draw theirs.",
          zh: "将牌已经清得差不多，明手只剩一张小黑桃，长将在你手里。现在攻出红心，明手没有红心。如果你用明手最后一张黑桃将吃，手里有更大将牌的防守方可以超将吃，你还失去了用来清将的那张牌。",
        },
      },
      {
        who: { en: "Discard instead", zh: "改为垫牌" },
        cards: "",
        hands: [
          { who: { en: "Dummy throws a club", zh: "明手垫掉梅花" }, cards: "5S AH KH QH 6D 4D 2D AC KC 8C 6C 3C 2C" },
          { who: { en: "Declarer keeps every trump", zh: "庄家一张将牌都不动" }, cards: "AS KS QS JS 9S 8H 4H 3H AD 7D 5D 7C 4C" },
        ],
        call: "Loser on loser",
        text: {
          en: "From dummy, throw a club loser on the heart. You lose a trick you were always going to lose. Dummy’s spade is still there, so you can draw the last trump yourself. Giving up one loser protected the trump suit. That is a loser on a loser: two losing cards, and you choose the one that keeps control.",
          zh: "从明手把一张本来就要输的梅花，垫在这张红心上。你输的是早晚要输的一墩。明手的黑桃还在，你自己可以清掉最后的将牌。放弃一个输墩，是为了保住将牌。这就是输墩垫输墩：两张都是输牌，你选那张能保住控制权的。",
        },
      },
    ],
  },
];
