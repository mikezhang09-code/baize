export type Lang = "en" | "zh";

export interface Copy {
  langSwitch: string;
  introEyebrow: string;
  lede: string;
  seed: string;
  start: string;
  playbook: string;
  laws: string;
  agreement: string;
  tutorial: string;
  playLesson: string;
  soundOn: string;
  soundOff: string;
  nextDeal: string;
  showResult: string;
  downloadDeal: string;
  newRubber: string;
  leave: string;
  leaveNow: string;
  we: string;
  they: string;
  above: string;
  gamesWon: string;
  thisGame: string;
  gameNeed: string;
  auction: string;
  score: string;
  noDeals: string;
  noCalls: string;
  yourCall: string;
  bidHelp: string;
  pass: string;
  double: string;
  redouble: string;
  yourOpening: string;
  auctionNow: string;
  waitingFirst: string;
  rubberWord: string;
  seedLine: string;
  shuffle: string;
  considering: string;
  winsTrick: string;
  youAreDummy: string;
  toPlay: string;
  playDummy: string;
  openingLead: string;
  yourCard: string;
  clickAgain: string;
  you: string;
  partner: string;
  opponent: string;
  vul: string;
  north: string;
  east: string;
  south: string;
  west: string;
  contractLine: string;
  passedOut: string;
  made: string;
  madeExtra: string;
  down: string;
  fourAces: string;
  fiveHonors: string;
  fourHonors: string;
  dealLabel: string;
  rubberTotal: string;
  lookAtTable: string;
  prevTrick: string;
  nextTrick: string;
  trickProgress: string;
  trickMeta: string;
  backToTable: string;
  close: string;
  delta: string;
  stoppedEarly: string;
  youWinRubber: string;
  theyWinRubber: string;
  rubberTie: string;
  rubberBonus: string;
  sideNS: string;
  sideEW: string;
  sideNeither: string;
  yourHand: string;
  dummyFan: string;
  playSelected: string;
}

const EN: Copy = {
  langSwitch: "中文",
  introEyebrow: "Four seats · one cloth",
  lede: "Rubber bridge. You sit South. Bid a contract with your partner, then take the tricks you promised. The score lives below the line until someone makes a game.",
  seed: "Deal seed",
  start: "Sit South and deal",
  playbook: "Play",
  laws: "Laws",
  agreement: "Agreement",
  tutorial: "Bidding lesson",
  playLesson: "Play lesson",
  soundOn: "Sound on",
  soundOff: "Sound off",
  nextDeal: "Next deal",
  showResult: "Result",
  downloadDeal: "Download deal",
  newRubber: "New rubber",
  leave: "Leave rubber",
  leaveNow: "End rubber now",
  we: "We · NS",
  they: "They · EW",
  above: "Above the line",
  gamesWon: "Games already won",
  thisGame: "This game",
  gameNeed: "100 makes a game",
  auction: "Auction",
  score: "Score",
  noDeals: "No deals yet",
  noCalls: "No calls yet",
  yourCall: "Your call",
  bidHelp: "Choose from the box, or pass. Double is only against an opponent’s bid.",
  pass: "Pass",
  double: "Double",
  redouble: "Redouble",
  yourOpening: "Your opening call",
  auctionNow: "Auction",
  waitingFirst: "Waiting for the first call",
  rubberWord: "Rubber",
  seedLine: "Rubber · seed {seed}",
  shuffle: "The deck is cut and dealt, one card at a time, starting on the dealer’s left.",
  considering: "{seat} is considering a call.",
  winsTrick: "{seat} wins the trick and will lead next.",
  youAreDummy: "You are dummy. Your cards stay face up and your partner plays both hands. You do not click.",
  toPlay: "{seat} to play.",
  playDummy: "Play from dummy, across the table. Your own cards stay in front of you. Click a dummy card once to lift it, again to play it.",
  openingLead: "Your opening lead. Click once to lift a card, again to play it. Dummy appears after the card hits the table.",
  yourCard: "Your card. Follow the suit led if you can. Click once to lift a card, again to play it.",
  clickAgain: "Click the raised card again to play it, or press Enter.",
  you: "You",
  partner: "Partner",
  opponent: "Opponent",
  vul: "Vul",
  north: "North",
  east: "East",
  south: "South",
  west: "West",
  contractLine: "{contract} by {seat}",
  passedOut: "Passed out",
  made: "{name}, made {tricks}",
  madeExtra: "{name}, made {tricks} (+{extra})",
  down: "{name}, down {n}",
  fourAces: "Four aces in one hand",
  fiveHonors: "Five trump honours in one hand",
  fourHonors: "Four trump honours in one hand",
  dealLabel: "Deal {n}",
  rubberTotal: "Rubber total · We {ns} · They {ew}",
  lookAtTable: "Look at the table",
  prevTrick: "Previous trick",
  nextTrick: "Next trick",
  trickProgress: "Trick {n} of {total}",
  trickMeta: "{leader} led · {winner} won",
  backToTable: "Back to the table",
  close: "Close",
  delta: "We {ns} · They {ew}",
  stoppedEarly: "Stopped early. The only side with a game scores 300, and the only side with a partscore scores 100. The higher total wins.",
  youWinRubber: "You and your partner take the rubber.",
  theyWinRubber: "East–West take the rubber on points.",
  rubberTie: "The rubber is a tie.",
  rubberBonus: "{side} won two games and the {bonus} rubber bonus. {winner}",
  sideNS: "North–South",
  sideEW: "East–West",
  sideNeither: "Neither side",
  yourHand: "Your own cards",
  dummyFan: "Dummy",
  playSelected: "Play this card",
};

const ZH: Copy = {
  langSwitch: "English",
  introEyebrow: "四家 · 一块台呢",
  lede: "橡皮桥牌。你坐南。和同伴把定约叫出来，再拿到你答应的墩。分数记在线下，直到有一方做成一局。",
  seed: "发牌种子",
  start: "坐南，发牌",
  playbook: "打法",
  laws: "规则",
  agreement: "约定",
  tutorial: "叫牌教程",
  playLesson: "打牌教程",
  soundOn: "声音开",
  soundOff: "声音关",
  nextDeal: "下一副",
  showResult: "结果",
  downloadDeal: "下载牌局",
  newRubber: "新的一盘",
  leave: "结束这盘",
  leaveNow: "现在结算",
  we: "我方 · 南北",
  they: "对方 · 东西",
  above: "线上",
  gamesWon: "已赢的局",
  thisGame: "这一局",
  gameNeed: "满 100 成局",
  auction: "叫牌",
  score: "记分",
  noDeals: "还没有牌",
  noCalls: "还没有人叫",
  yourCall: "轮到你叫",
  bidHelp: "从右边的叫牌盒里选，或选不叫。加倍只能针对对方的叫品。",
  pass: "不叫",
  double: "加倍",
  redouble: "再加倍",
  yourOpening: "由你先叫",
  auctionNow: "叫牌",
  waitingFirst: "等待第一家叫牌",
  rubberWord: "一盘",
  seedLine: "橡皮桥 · 种子 {seed}",
  shuffle: "牌已洗好，从发牌人左手边起，顺时针一张一张发出去。",
  considering: "{seat}正在考虑叫品。",
  winsTrick: "{seat}赢了这一墩，由这一家领出下一墩。",
  youAreDummy: "你是明手。牌面朝上，同伴打两手牌。你不要点牌。",
  toPlay: "轮到{seat}出牌。",
  playDummy: "出对面明手的牌。你自己的牌仍留在下面。点明手的牌一下抬起，再点一下打出。",
  openingLead: "由你首攻。点一下抬起，再点一下打出。牌落桌后，明手才摊开。",
  yourCard: "轮到你出牌。有领出的花色就必须跟。点一下抬起，再点一下打出。",
  clickAgain: "再点这张抬起的牌打出，或按 Enter。",
  you: "你",
  partner: "同伴",
  opponent: "对手",
  vul: "有局",
  north: "北",
  east: "东",
  south: "南",
  west: "西",
  contractLine: "{seat} 打 {contract}",
  passedOut: "四家不叫",
  made: "{name}，做成 {tricks} 墩",
  madeExtra: "{name}，做成 {tricks} 墩（超 {extra}）",
  down: "{name}，宕 {n}",
  fourAces: "一家握有四张 A",
  fiveHonors: "一家握有五张将牌大牌",
  fourHonors: "一家握有四张将牌大牌",
  dealLabel: "第 {n} 副",
  rubberTotal: "本盘累计 · 我方 {ns} · 对方 {ew}",
  lookAtTable: "看牌桌",
  prevTrick: "上一墩",
  nextTrick: "下一墩",
  trickProgress: "第 {n} 墩 / {total}",
  trickMeta: "{leader} 首攻 · {winner} 赢",
  backToTable: "回到牌桌",
  close: "关闭",
  delta: "我方 {ns} · 对方 {ew}",
  stoppedEarly: "提前结束。只有一方有局时记 300，只有一方有部分定约分时记 100。总分高的一方赢。",
  youWinRubber: "你和同伴赢了这一盘。",
  theyWinRubber: "东西家靠分数赢了这一盘。",
  rubberTie: "这一盘打平。",
  rubberBonus: "{side}先赢两局，橡皮分 {bonus}。{winner}",
  sideNS: "南北",
  sideEW: "东西",
  sideNeither: "双方都没有",
  yourHand: "你自己的牌",
  dummyFan: "明手",
  playSelected: "打出这张",
};

const DICT: Record<Lang, Copy> = { en: EN, zh: ZH };

export function copy(lang: Lang): Copy {
  return DICT[lang];
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

export function otherLang(lang: Lang): Lang {
  return lang === "en" ? "zh" : "en";
}
