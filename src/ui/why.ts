import type { CallMeaning } from "../engine/ai/coach";
import type { PlayReason } from "../engine/ai/playCard";
import type { CallDetail, CallWhy, CardWhy, PlayRole, Why, WhyLog } from "../engine/ai/why";
import type { Suit } from "../engine/types";
import type { Lang } from "./i18n";

/**
 * The words of the "Why?" note for a robot's call or card, in English and Chinese.
 * They say what the call shows in the robots' agreement, or which technique the card
 * follows, never what else the robot holds.
 */

const SUIT_EN: Record<Suit, string> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
const SUIT_ZH: Record<Suit, string> = { S: "黑桃", H: "红心", D: "方块", C: "梅花" };

type Pair = [en: string, zh: string];

function pick(lang: Lang, [en, zh]: Pair): string {
  return lang === "zh" ? zh : en;
}

function meaningPair(meaning: CallMeaning): Pair {
  const s = "suit" in meaning ? meaning.suit : null;
  const en = s ? SUIT_EN[s] : "";
  const zh = s ? SUIT_ZH[s] : "";
  switch (meaning.kind) {
    case "open-pass":
      return ["Not enough to open: under 12 points (10–11 without a long, shapely hand), and no preempt.", "不够开叫：不到 12 点（10–11 点但牌型不够长），也不够阻击。"];
    case "open-1nt":
      return ["15–17 points, balanced, no five-card major.", "15–17 点，平均牌型，没有五张高花。"];
    case "open-2nt":
      return ["20–21 points, balanced.", "20–21 点，平均牌型。"];
    case "open-2c":
      return ["The strong opening: 22 or more points. Partner must answer.", "强开叫：22 点或更多，同伴必须应叫。"];
    case "open-weak-two":
      return [`A weak two: six good ${en}, about 6–10 points.`, `弱二：六张好的${zh}，大约 6–10 点。`];
    case "open-preempt":
      return [`A preempt: seven or more ${en}, about 5–10 points. It takes bidding room from the opponents.`, `阻击：七张以上${zh}，大约 5–10 点，抢走对方的叫牌空间。`];
    case "open-major":
      return [`Five or more ${en} and an opening hand.`, `五张以上${zh}，有开叫牌力。`];
    case "open-minor":
      return ["The longer minor, with no five-card major.", "没有五张高花，开叫较长的低花。"];
    case "stayman":
      return ["Stayman: asks partner for a four-card major.", "斯台曼：问同伴有没有四张高花。"];
    case "transfer":
      return [`A transfer: shows five or more ${en} and asks partner to bid them.`, `转移叫：表示五张以上${zh}，请同伴叫${zh}。`];
    case "raise":
      return [`Supports partner’s ${en}.`, `支持同伴的${zh}。`];
    case "new-suit":
      return [`Shows ${en}.`, `表示有${zh}。`];
    case "rebid":
      return [`Bids ${en} again, showing extra length.`, `再叫${zh}，表示这门花色更长。`];
    case "overcall":
      return [`An overcall: a good suit of five or more ${en}.`, `争叫：五张以上好的${zh}。`];
    case "notrump":
      return ["Notrump: a balanced hand, with a guard in any suit the opponents bid.", "无将：平均牌型，对方叫过的花色都有止张。"];
    case "takeout-double":
      return ["A takeout double: short in their suit, support for the others, opening values. Partner must bid.", "技术性加倍：对方花色短，其他花色有支持，有开叫牌力。同伴必须叫牌。"];
    case "negative-double":
      return ["A negative double: four cards in the unbid major, after partner opened and the opponents came in.", "否定性加倍：同伴开叫、对方争叫后，表示有四张未叫的高花。"];
    case "double":
      return ["Double: for penalty, or to show strength in this auction.", "加倍：惩罚性加倍，或在这个叫牌进程中表示实力。"];
    case "redouble":
      return ["Redouble: expects to make it, or shows strength after their double.", "再加倍：预计能做成，或在对方加倍后表示实力。"];
    case "pass":
      return ["Pass: nothing more to show.", "不叫：没有更多要表达的。"];
  }
}

function detailPair(detail: CallDetail, why: CallWhy, suit: Suit | null): Pair {
  const en = suit ? SUIT_EN[suit] : "";
  const zh = suit ? SUIT_ZH[suit] : "";
  switch (detail) {
    case "open-one":
      return ["About 12–21 points, or 10–11 with a long, shapely hand.", "大约 12–21 点；牌型好、花色长时 10–11 点也开叫。"];
    case "nt-pass":
      return ["Passes partner’s 1NT: under 8 points and no five-card major.", "同伴开叫 1NT 后不叫：不到 8 点，没有五张高花。"];
    case "nt-stayman":
      return ["8 or more points and at least one four-card major.", "8 点以上，至少有一门四张高花。"];
    case "nt-invite":
      return ["8–9 points: invites game in notrump.", "8–9 点：邀请无将成局。"];
    case "nt-game":
      return ["10 or more points: enough for game beside partner’s 15–17.", "10 点以上：加上同伴的 15–17 点足够成局。"];
    case "nt-quantitative":
      return ["16–17 points: invites a slam in notrump.", "16–17 点：邀请无将满贯。"];
    case "nt-slam":
      return ["18 or more points: enough for slam beside partner’s 15–17.", "18 点以上：加上同伴的 15–17 点足够满贯。"];
    case "2nt-pass":
      return ["Passes partner’s 2NT: 0–3 points.", "同伴开叫 2NT 后不叫：0–3 点。"];
    case "2nt-game":
      return ["4 or more points: enough for game beside partner’s 20–21.", "4 点以上：加上同伴的 20–21 点足够成局。"];
    case "2nt-major":
      return [`Six or more ${en}: chooses game in the major.`, `六张以上${zh}：选择高花成局。`];
    case "2nt-quantitative":
      return ["11–12 points: invites a slam in notrump.", "11–12 点：邀请无将满贯。"];
    case "2nt-slam":
      return ["13 or more points: enough for slam beside partner’s 20–21.", "13 点以上：加上同伴的 20–21 点足够满贯。"];
    case "2c-wait":
      return ["2♦ waits: it says little about the hand and lets partner describe theirs.", "2♦ 是等待叫：几乎不说明自己的牌，让同伴继续描述。"];
    case "2c-suit":
      return [`8 or more points and five or more ${en}.`, `8 点以上，五张以上${zh}。`];
    case "2c-notrump":
      return ["8 or more points, balanced.", "8 点以上，平均牌型。"];
    case "suit-pass":
      return ["Passes partner’s opening: usually under 6 points.", "同伴开叫后不叫：通常不到 6 点。"];
    case "raise-simple":
      return ["A single raise: 6–9 points counting shortness, three or more trumps.", "单加叫：计算短门后 6–9 点，三张以上将牌。"];
    case "raise-invite":
      return ["A jump raise: 10–12 points counting shortness, inviting game.", "跳加叫：计算短门后 10–12 点，邀请成局。"];
    case "raise-game":
      return ["Raises to game: 13 or more points counting shortness.", "加叫到成局：计算短门后 13 点以上。"];
    case "minor-raise":
      return [`6–9 points, five or more ${en}, no four-card major.`, `6–9 点，五张以上${zh}，没有四张高花。`];
    case "minor-limit":
      return [`A jump raise: 10–12 points, five or more ${en}, no four-card major. Invites game.`, `跳加叫：10–12 点，五张以上${zh}，没有四张高花。邀请成局。`];
    case "minor-game":
      return [`13 or more points and five or more ${en}, without a guard in every other suit for notrump.`, `13 点以上，五张以上${zh}，其他花色没有全部止张，不打无将。`];
    case "new-suit-one":
      return [`6 or more points and four or more ${en}. Partner must bid again.`, `6 点以上，四张以上${zh}。同伴必须再叫。`];
    case "new-suit-two":
      return [`10 or more points and four or more ${en}.`, `10 点以上，四张以上${zh}。`];
    case "resp-1nt":
      return ["6–12 points, with nothing better to bid.", "6–12 点，没有更好的叫品。"];
    case "resp-2nt":
      return ["13 or more points, balanced. Forcing to game.", "13 点以上，平均牌型，逼叫到成局。"];
    case "resp-3nt":
      return ["13 or more points, five or more cards in partner’s minor and a guard in every other suit.", "13 点以上，同伴的低花五张以上，其他花色都有止张。"];
    case "preempt-pass":
      return ["Passes partner’s preempt: no fit, or not enough for game.", "同伴阻击后不叫：没有配合，或不够成局。"];
    case "preempt-raise":
      return ["Raises partner’s preempt: three or more trumps and 8 or more points counting shortness.", "加叫同伴的阻击：三张以上将牌，计算短门后 8 点以上。"];
    case "preempt-game":
      return ["Raises to game: three or more trumps and 16 or more points counting shortness.", "加叫到成局：三张以上将牌，计算短门后 16 点以上。"];
    case "preempt-3nt":
      return ["16 or more points, balanced: tries 3NT.", "16 点以上，平均牌型：试打 3NT。"];
    case "ace-ask":
      return ["Blackwood: asks partner how many aces they hold.", "黑木问叫：问同伴有几张 A。"];
    case "ace-answer": {
      const aces = why.aces ?? 0;
      if (aces === 0) return ["Answers Blackwood: no aces, or all four.", "回答黑木：没有 A，或四张 A。"];
      return [`Answers Blackwood: ${aces === 1 ? "one ace" : `${aces} aces`}.`, `回答黑木：${aces} 张 A。`];
    }
    case "ace-signoff":
      return ["Two aces are missing, so it stops at the five level.", "缺两张 A，所以停在五阶。"];
    case "ace-slam":
      return ["No more than one ace is missing, so it bids the slam.", "最多缺一张 A，所以叫满贯。"];
  }
}

/** Details that already say everything the call means. */
const STANDS_ALONE = new Set<CallDetail>([
  "2c-wait",
  "2c-suit",
  "2nt-major",
  "new-suit-one",
  "new-suit-two",
  "suit-pass",
  "nt-pass",
  "2nt-pass",
  "preempt-pass",
  "ace-ask",
  "ace-answer",
  "ace-signoff",
  "ace-slam",
]);

function reachesPair(reaches: CallWhy["reaches"]): Pair | null {
  if (reaches === "game") return ["It reaches game.", "到达成局。"];
  if (reaches === "small-slam") return ["It bids a small slam.", "这是小满贯。"];
  if (reaches === "grand-slam") return ["It bids a grand slam.", "这是大满贯。"];
  return null;
}

export function callWhyText(lang: Lang, why: CallWhy): string {
  const suit = "suit" in why.meaning ? why.meaning.suit : null;
  const parts: Pair[] = [];
  // A notrump call with a range says it all: the general notrump words would not fit a 1NT answer.
  if (why.detail && (STANDS_ALONE.has(why.detail) || why.meaning.kind === "notrump")) {
    parts.push(detailPair(why.detail, why, suit));
  } else {
    parts.push(meaningPair(why.meaning));
    if (why.detail) parts.push(detailPair(why.detail, why, suit));
    else {
      const reaches = reachesPair(why.reaches);
      if (reaches) parts.push(reaches);
    }
  }
  return parts.map((part) => pick(lang, part)).join(" ");
}

const PLAY: Record<PlayReason, Pair> = {
  forced: ["Follows suit.", "跟出同花色。"],
  "lead-partner-suit": ["Leads the suit partner bid.", "首攻同伴叫过的花色。"],
  "lead-sequence": ["Leads the top of a sequence of high cards.", "领出连张大牌中最大的一张。"],
  "lead-standard": [
    "A standard lead: fourth highest from a long suit, low from three, the top of two, or a singleton against a trump contract.",
    "常规首攻：长套第四大，三张出小，两张出大，有将定约时也可能攻单张。",
  ],
  "return-partner-suit": ["Returns partner’s suit.", "回攻同伴的花色。"],
  "ruff-short-hand": ["Leads a loser to ruff in the hand with fewer trumps, before drawing trumps.", "先不清将，领出输张，在将牌较短的一手将吃。"],
  "draw-trumps": ["Draws the opponents’ trumps.", "清将：把对方的将牌调出来。"],
  "trumps-drop": ["Cashes a top trump, playing for the missing honour to fall rather than taking a finesse.", "兑现大将牌，打对方大牌掉落，而不是飞牌。"],
  "lead-toward": ["Leads toward the high cards in the other hand, to take a finesse.", "向另一手的大牌出牌，准备飞牌。"],
  "cash-winner": ["Cashes a winner.", "兑现一个赢张。"],
  "cross-to-winners": ["Crosses to the other hand to reach its winners.", "过桥到另一手，去兑现那边的赢张。"],
  "develop-suit": ["Leads a side suit to set up extra tricks.", "领出一门边花，树立更多赢墩。"],
  "partner-winning": ["Partner is already winning the trick, so it saves its good cards.", "同伴已经在赢这一墩，所以留着好牌。"],
  "second-hand": ["Second hand low, unless it can take a sure winner.", "第二家出小，除非能拿下稳赢的一墩。"],
  "second-hand-ruff": ["Second hand ruffs: partner can’t be counted on to win this trick.", "第二家将吃：不能指望同伴赢这一墩。"],
  "third-hand-high": ["Third hand high: plays high enough to stop the last player winning cheaply.", "第三家出大：出得够大，让最后一家不能便宜地赢。"],
  "third-hand": ["Third hand: beats the card on the table as cheaply as it can, or takes a finesse; otherwise plays low.", "第三家：尽量便宜地压过桌上的牌，或飞牌；压不过就出小。"],
  "last-hand": ["Last to play: wins as cheaply as it can, otherwise plays low.", "最后出牌：能赢就用最小的牌赢，否则出小。"],
  "let-partner-win": ["Discards rather than ruffs, leaving the trick to partner’s top card.", "垫牌而不将吃，让同伴的大牌赢这一墩。"],
  "declarer-second-win": ["Takes the trick now with a winner.", "现在就用赢张拿下这一墩。"],
  "win-cheaply": ["Wins the trick as cheaply as it can.", "用尽量小的牌赢下这一墩。"],
  analysis: [
    "Chosen by looking ahead: it tried many layouts of the hidden cards, and this card did best.",
    "向前推算后选出：它试了许多种暗牌分布，这张牌效果最好。",
  ],
  rule: ["Played by the robots’ general rules.", "按机器人的一般规则出牌。"],
  "dummy-lead": ["Declarer leads from dummy to work on this suit.", "庄家从明手出牌，开始做这门花色。"],
};

/** Words for a role where the technique's own words would not fit what the card did. */
function rolePair(reason: PlayReason, role: PlayRole): Pair | null {
  if (reason === "forced") {
    if (role === "lead") return ["Leads its last card.", "领出最后一张牌。"];
    if (role === "ruff") return ["Out of the suit led, so it ruffs.", "没有领出的花色，所以将吃。"];
    if (role === "discard") return ["Out of the suit led, so it discards.", "没有领出的花色，所以垫牌。"];
    return null;
  }
  if (role === "discard" && (reason === "second-hand" || reason === "third-hand" || reason === "last-hand")) {
    return reason === "second-hand"
      ? ["Second hand: out of the suit led, it discards.", "第二家：没有领出的花色，垫一张。"]
      : reason === "third-hand"
        ? ["Third hand: out of the suit led, it discards.", "第三家：没有领出的花色，垫一张。"]
        : ["Last to play: out of the suit led, it discards.", "最后出牌：没有领出的花色，垫一张。"];
  }
  if (role === "ruff" && (reason === "third-hand" || reason === "last-hand" || reason === "win-cheaply")) {
    return ["Ruffs to win the trick.", "将吃赢下这一墩。"];
  }
  return null;
}

export function cardWhyText(lang: Lang, why: CardWhy): string {
  const base = rolePair(why.reason, why.role) ?? PLAY[why.reason] ?? PLAY.rule;
  const close: Pair = ["It was a close call.", "这是一个很接近的选择。"];
  return why.closeCall ? `${pick(lang, base)} ${pick(lang, close)}` : pick(lang, base);
}

export function whyText(lang: Lang, why: Why): string {
  return why.kind === "call" ? callWhyText(lang, why) : cardWhyText(lang, why);
}

const REASONS = new Set(Object.keys(PLAY));

function isCallWhy(value: unknown): value is CallWhy {
  const why = value as Partial<CallWhy> | null;
  return !!why && why.kind === "call" && typeof why.meaning === "object" && why.meaning !== null && typeof (why.meaning as { kind?: unknown }).kind === "string";
}

function isCardWhy(value: unknown): value is CardWhy {
  const why = value as Partial<CardWhy> | null;
  return !!why && why.kind === "card" && typeof why.reason === "string" && REASONS.has(why.reason) && typeof why.role === "string";
}

/** A reason log read from storage or the network, with anything unreadable dropped to null. */
export function parseWhyLog(value: unknown): WhyLog | null {
  const log = value as { calls?: unknown; cards?: unknown } | null;
  if (!log || typeof log !== "object" || !Array.isArray(log.calls) || !Array.isArray(log.cards)) return null;
  return {
    calls: log.calls.slice(0, 400).map((entry) => (isCallWhy(entry) ? entry : null)),
    cards: log.cards.slice(0, 52).map((entry) => (isCardWhy(entry) ? entry : null)),
  };
}
