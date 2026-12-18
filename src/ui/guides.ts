import { copy, type Lang } from "./i18n";

export function rulesOverlay(lang: Lang): string {
  const text = copy(lang);
  const body =
    lang === "zh"
      ? `<p>四个人，两对同伴。北坐在你对面。一副牌 52 张，每人 13 张，从发牌人左边开始顺时针发。A 最大。叫牌时花色从低到高是梅花、方块、红心、黑桃，无将最高。</p>
    <h3>叫牌</h3>
    <p>一次叫品是不叫、加倍、再加倍，或者一个阶（1 到 7）加一个花色。新的叫品必须比上一个更高。加倍只能针对对方刚刚叫出的定约，再加倍只能针对对方对你方定约的加倍。之后任何人再叫一个新花色或新阶，原来的加倍就取消。四家都不叫，这副牌作废。有人叫过之后，连续三个不叫，叫牌结束。</p>
    <p>庄家是定约一方里第一个叫出最终花色的人，不一定是最后一次叫牌的人。同伴是明手。庄家左边的对手首攻，然后明手摊牌，庄家打这两手牌。有领出的花色就必须跟。这一墩由领出花色里最大的牌赢得，除非有人出将，将牌大的赢。</p>
    <h3>记分</h3>
    <p>只有叫到并且做成的墩记在线下：低花每墩 20，高花每墩 30，无将第一墩 40、以后每墩 30。加倍把这个墩分乘二，再加倍乘四。线下凑满 100 就是一局，画一条线，这一方下一副起有局。超墩、做成加倍的 50 或再加倍的 100、满贯、大牌奖和罚分都记在线上。</p>
    <p>未加倍的宕墩，无局每墩 50，有局每墩 100。加倍后无局是第一墩 100、接着 200、200，之后每墩 300；有局是第一墩 200、之后每墩 300。再加倍是加倍的两倍。小满贯做成，无局 500、有局 750；大满贯 1000 或 1500。一方先赢两局，这一盘结束：对方没有赢过局是 700，对方赢过一局是 500。总分高的赢，即使局是对方先拿满的。提前结束时，只有一方有局记 300，只有一方有部分定约分记 100。</p>
    <p>将牌的 AKQJ10 里，一家握有四张记 100，五张记 150。无将时一家握有四张 A 记 150。这是橡皮桥记分，不是复式桥，所以没有做成局就立刻给的 300 或 500。</p>
    <h3>机器人的约定</h3>
    <p>五张高花、较好低花、15–17 点 1NT、斯台曼和转叫、强 2♣、弱二和弱三、否定性加倍，以及问 A 的 4NT。他们不会看规则不允许看的牌。</p>`
      : `<p>Four players, two partnerships. North sits across from you. A deal is 13 cards each from a 52-card deck, dealt clockwise from the dealer’s left. Aces are high. In the auction, clubs rank below diamonds, then hearts, spades, and notrump.</p>
    <h3>Auction</h3>
    <p>A call is pass, double, redouble, or a bid of a level (1–7) and a strain. Each bid must outrank the one before it. Double applies only to the opponents’ last bid, and redouble only to a double of your side’s bid. A later bid cancels them. Four passes throw the deal in. After a bid, three passes close the auction.</p>
    <p>Declarer is the first player on the contracting side who named the final strain. The partner is dummy. The left-hand opponent leads, dummy is faced, and declarer plays both of those hands. You must follow suit. The highest card of the suit led wins unless a trump is played.</p>
    <h3>Score</h3>
    <p>Only bid tricks go below the line: 20 in a minor, 30 in a major, and 40 then 30 in notrump. Doubled contracts double that; redoubled ones multiply by four. One hundred below the line is a game, a line is drawn, and that side is vulnerable next time. Overtricks, the 50 or 100 for a successful double, slam bonuses, honours, and penalties sit above the line.</p>
    <p>Undoubled undertricks are 50 each when not vulnerable and 100 when vulnerable. Doubled undertricks are 100, then 200, 200, then 300 when not vulnerable, and 200 then 300 when vulnerable. Redoubled penalties are twice that. A small slam made is 500 or 750; a grand slam is 1000 or 1500. Two games end the rubber: 700 if the opponents have none, otherwise 500. The higher total wins, even if the other side took the games. Stopped early, the only side with a game scores 300 and the only side with a partscore scores 100.</p>
    <p>Four trump honours in one hand score 100, five score 150, and four aces in one hand at notrump score 150. This is rubber scoring, not duplicate, so there is no instant 300 or 500 for bidding a game.</p>
    <h3>What the robots promise</h3>
    <p>Five-card majors, better minor, 15–17 1NT, Stayman and transfers, a strong 2♣, weak twos and threes, negative doubles, and 4NT asking for aces. They never look at a hand the laws would hide.</p>`;
  const eyebrow = lang === "zh" ? "规则简表" : "The laws, in brief";
  const title = lang === "zh" ? "这张桌上的橡皮桥" : "Rubber bridge at this table";
  return `<div class="overlay"><article class="sheet rules">
    <p class="eyebrow">${eyebrow}</p>
    <h2>${title}</h2>
    ${body}
    <button type="button" class="primary" data-action="close-rules">${text.backToTable}</button>
  </article></div>`;
}

export function agreementOverlay(lang: Lang): string {
  const text = copy(lang);
  const body =
    lang === "zh"
      ? `<ul>
      <li>12 点或更多开叫一门花色；10–11 点时，点力加上最长两门的张数达到 20 也开叫。高花保证五张。没有高花就叫较长的低花；低花 4–4 叫方块，3–3 叫梅花。</li>
      <li>1NT 是 15–17 点的平均牌型。2♣ 问四张高花。2♦ 和 2♥ 分别转叫红心和黑桃。2NT 是邀请，3NT 是成局。</li>
      <li>18–19 点的平均牌先开叫一门低花，下一轮叫 2NT；对方争叫后也一样，低限牌不叫 2NT。开叫 2NT 是 20–21 点。2♣ 是强牌，大约 22 点或更多，2♦ 是等候。</li>
      <li>加叫同伴的高花：6–9 点叫到二阶，10–12 点叫到三阶，再多就叫到成局。双张多算 1 点，单张多算 2 点，缺门多算 3 点。</li>
      <li>一阶应叫新花色大约 6 点。二阶新花色大约 10 点。</li>
      <li>弱二是六张套、大约 6–10 点。三阶开叫是七张套，不够开叫的牌力。</li>
      <li>争叫是五张套。对开叫花色的加倍是技术性加倍：这门短（有 13 点和四张未叫高花时可以有三张），其他花色有支持。</li>
      <li>同伴开叫、对方争叫后，应叫人的加倍是否定性加倍：有四张未叫的高花，一阶 6 点以上，二阶 8 点以上。</li>
      <li>对方一阶开叫后两家不叫，最后一家可以用较少的牌力再开口：加倍、争叫，或 11–14 点平均牌叫 1NT。</li>
      <li>有配合的花色后，4NT 问 A：5♣ 是零或四个，5♦ 一个，5♥ 两个，5♠ 三个。缺两个 A 就停在五阶。在 1NT 或 2NT 后没有配合时，4NT 是邀请 6NT。</li>
    </ul>
    <p>机器人按这张约定卡叫牌。你可以叫别的，但同伴会按这套语言来理解你。</p>`
      : `<ul>
      <li>Open one of a suit with 12 or more points, or with 10–11 when the points plus the lengths of the two longest suits make 20. Majors promise five cards. With no major, open the longer minor; 4–4 is diamonds, 3–3 is clubs.</li>
      <li>1NT is 15–17 balanced. 2♣ asks for a four-card major. 2♦ and 2♥ are transfers to hearts and spades. 2NT invites, 3NT is to play.</li>
      <li>With a balanced 18–19, open one of a minor and rebid 2NT, even after an overcall; a minimum never rebids 2NT. A 2NT opening is 20–21. 2♣ is strong, about 22 or more, and 2♦ waits.</li>
      <li>A raise of partner’s major is 6–9 at the two level, 10–12 at the three level, and game with more. A doubleton counts 1 extra, a singleton 2, a void 3.</li>
      <li>A new suit at the one level shows about 6 points. At the two level it shows about 10.</li>
      <li>Weak twos are a six-card suit and about 6–10 points. Three-level openings are seven cards and less than an opening hand.</li>
      <li>An overcall is a five-card suit. A double of an opening suit bid is for takeout: short in that suit (three cards at most, and then 13+ with a four-card major), with support for the others.</li>
      <li>After partner opens and they overcall, responder’s double is negative: four cards in an unbid major, with 6+ at the one level or 8+ at the two level.</li>
      <li>After their one-level opening and two passes, the last player reopens on less: a double, an overcall, or 1NT with a balanced 11–14.</li>
      <li>Once a suit is agreed, 4NT asks for aces: 5♣ none or four, 5♦ one, 5♥ two, 5♠ three. Missing two, the asker stops at five. Over 1NT or 2NT with no fit, 4NT invites 6NT.</li>
    </ul>
    <p>The robots follow this card. You may bid what you like; partner will read your calls in this language.</p>`;
  const eyebrow = lang === "zh" ? "同伴约定" : "Partnership agreement";
  const title = lang === "zh" ? "简明美国标准" : "Plain Standard American";
  return `<div class="overlay"><article class="sheet rules">
    <p class="eyebrow">${eyebrow}</p>
    <h2>${title}</h2>
    ${body}
    <button type="button" class="primary" data-action="close-convention">${text.close}</button>
  </article></div>`;
}
