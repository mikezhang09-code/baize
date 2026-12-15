import type { PlayState } from "../engine/types";
import { copy, type Lang } from "./i18n";
import type { GuideTab, Model, Phase } from "./model";

export const GUIDE_TABS = ["plan", "trump", "nt", "defense", "habits"] as const;
export type { GuideTab };

const TAB_LABEL: Record<Lang, Record<GuideTab, string>> = {
  en: { plan: "Declarer", trump: "Trump", nt: "Notrump", defense: "Defence", habits: "Habits" },
  zh: { plan: "做庄", trump: "有将", nt: "无将", defense: "防守", habits: "实践" },
};

/** Which chapter is useful for the seat and contract in front of the player. */
export function suggestedGuide(state: { phase: Phase; play: PlayState | null }): GuideTab {
  const play = state.play;
  const inPlay = state.phase === "play" || state.phase === "resolve";
  if (inPlay && play) {
    const declaring = play.contract.declarer === "S" || play.dummy === "S";
    if (!declaring) return "defense";
    return play.contract.strain === "NT" ? "nt" : "trump";
  }
  if (state.phase === "bid") return "habits";
  return "plan";
}

const CHAPTER: Record<Lang, Record<GuideTab, string>> = {
  zh: {
    plan: `<h3>先计划，再出第一张牌</h3>
    <p>明手放下来之后，先不要急着拿大牌。把两手牌当成一副牌看几秒。</p>
    <ol>
      <li>数赢墩。A，以及肯定拿得到的 K，都算进去。定约要的墩数是 6 加叫到的阶，比如 4♥ 要 10 墩。</li>
      <li>数还差几墩。差的墩从树立长套、将吃或飞牌里来。</li>
      <li>找进手张。下一步要从哪一手出牌，那一手就得有办法拿到出牌权。</li>
      <li>决定输墩什么时候输。能站住的输墩早输；会把出牌权送给对方长套的输墩晚输。</li>
    </ol>
    <p class="note">定约已经够了就别再冒险。一个超墩通常不值得用定约去换。</p>`,
    trump: `<h3>有将定约</h3>
    <p>多数时候先清将。对手手里还有将牌，你的边花赢墩就可能被将吃掉。</p>
    <ul>
      <li>先清将的例外：你必须马上将吃才够墩；两手都短，适合交叉将吃；或者将牌要飞，飞的那张还不能现在打。</li>
      <li>从将牌短的一手开始打将，长的一手留着进手。不要在长将那一手连续拔，把短的一手堵死。</li>
      <li>边花同样从短的一手拿大牌。</li>
      <li>有单张或双张、对面还有将牌时，先送掉输墩再将吃，往往比先清将多一墩。</li>
      <li>将牌飞牌：AQ 对面是小牌，从小牌那一手出，下一手不出现 K 就放 Q。将牌很长、外面只剩一两张时，直接打 A 让 K 掉下来常常更安全。</li>
    </ul>
    <p class="note">飞牌之前先问：这一飞如果输了，定约还在不在。不在，就找不飞的打法。</p>`,
    nt: `<h3>无将定约</h3>
    <p>无将没有将吃。墩的来源是顶张，加上一套能树立起来的长牌。</p>
    <ul>
      <li>先数顶张，再选最长、最容易立住的花色。3NT 只要 9 墩。</li>
      <li>树立长套时从短的一手打。短的一手的大牌先拿掉，长的一手才不会堵住。</li>
      <li>忍让。对手攻出一套长牌时，庄家常常忍到第三轮再拿 A，让另一家以后进不了手。</li>
      <li>进手张要留给“下一步必须由那一手出牌”的时候。</li>
      <li>飞牌把出牌权放在大牌组合的对面，让后出的那一手决定上不上 Q 或 J。</li>
    </ul>
    <p class="note">无将里，谁的长套先立住，谁就拿后面的墩。防守攻得对的时候，忍让比急着拿 A 更重要。</p>`,
    defense: `<h3>防守</h3>
    <p>首攻在明手摊开之前就定了。先看同伴叫过什么，再看自己的连张。</p>
    <ul>
      <li>对无将：从自己最长的套出牌。有 AKQ、KQJ 这种三张连张，出最大的；否则出第四张。</li>
      <li>对有将：优先出同伴叫过的花色。有连张出顶张，比如从 KQ 出 K。单张小牌有时可以打，希望以后用将吃回来。</li>
      <li>不要主动从 AQ、AJ、KJ 这种组合出小牌，那是把飞牌送给庄家。</li>
      <li>没有明确的好花色时，不要无故攻将。只有你判断庄家要靠边花将吃，才考虑攻将。</li>
    </ul>
    <h3>跟牌</h3>
    <ul>
      <li>第二家出小。还不知道同伴能出什么时，先留着大牌。</li>
      <li>第三家出大。用最小的能赢的牌去争这一墩。</li>
      <li>同伴已经在赢这一墩，出最小的牌。</li>
      <li>大牌盖大牌。对手打出 Q，你有 K 就考虑盖；不要盖同伴打出的大牌。</li>
      <li>缺门可以将吃，但只在对手正要赢这一墩的时候。同伴已经赢了就垫牌。</li>
    </ul>`,
    habits: `<h3>这张桌上用得上的习惯</h3>
    <ul>
      <li>点一张牌是选中，它会抬起来；再点一次才打出去。轮到你出的那手牌，会出现在屏幕下方。</li>
      <li>你做庄时，首攻之后先出明手。明手的牌会移到下方让你点，不要在桌对面找小牌。</li>
      <li>你是明手时不要出牌。牌面朝上，庄家打两手。</li>
      <li>叫牌按成局来想。无将成局是 3NT，高花是 4，低花是 5。低花没有超值牌力时，先想 3NT。</li>
      <li>同伴的 1NT 是 15–17 点、平均牌型。2♣ 问高花，2♦ 和 2♥ 是转叫。</li>
      <li>低阶花色的加倍多半是技术性加倍，要同伴选花色，不是惩罚。</li>
      <li>每一墩打完，数两件事：外面还剩几张将牌，关键的 A 和 K 出过没有。</li>
      <li>定约已经做成，就拿稳赢墩。还差一墩，再去飞。</li>
    </ul>
    <p class="note">按 ? 可以在叫牌或出牌时打开这一页。机器人会等你合上再继续。Esc 合上。</p>`,
  },
  en: {
    plan: `<h3>Plan, then play the first card</h3>
    <p>When dummy comes down, do not grab an ace. Look at the two hands as one for a moment.</p>
    <ol>
      <li>Count winners: aces, and kings that must score. The contract needs 6 plus its level. Four hearts needs 10 tricks.</li>
      <li>Count how many more you need. Those come from a long suit, a ruff, or a finesse.</li>
      <li>Find entries. The hand that must lead next needs a way to win the lead.</li>
      <li>Decide when to lose tricks. Lose safe tricks early. Do not give the opponents the lead in their long suit if you can avoid it.</li>
    </ol>
    <p class="note">Once the contract is safe, stop gambling. One overtrick is rarely worth the contract.</p>`,
    trump: `<h3>Trump contracts</h3>
    <p>Usually draw trumps first. A side-suit winner is not a winner while an opponent still has a trump.</p>
    <ul>
      <li>Exceptions: you need a ruff to make the contract, both hands are short and a crossruff is the plan, or you must finesse in trumps before cashing the ace.</li>
      <li>Start trumps from the shorter hand. Do not cash them all from the long hand and block the short one.</li>
      <li>Cash side-suit winners from the short side too.</li>
      <li>With a singleton or doubleton opposite a trump, lose the loser first and ruff later. That often beats drawing trumps at once.</li>
      <li>Trump finesse: with AQ opposite small cards, lead small toward the queen. If the king does not appear, play the queen. With a very long trump suit and only one or two cards out, cashing the ace is often safer.</li>
    </ul>
    <p class="note">Before a finesse, ask whether the contract survives if it loses. If it does not, look for a line that does not finesse.</p>`,
    nt: `<h3>Notrump</h3>
    <p>There is no ruff. Tricks come from top cards plus one suit you can establish.</p>
    <ul>
      <li>Count top tricks, then pick the longest suit that can be set up. Three notrump needs nine tricks.</li>
      <li>Start the long suit from the short side, so the long hand is not blocked.</li>
      <li>Hold up. When the opponents lead their long suit, declarer often wins the ace on the third round, so the other defender cannot get back in.</li>
      <li>Save an entry for the hand that must lead next.</li>
      <li>Lead toward a tenace, and let the hand that plays last decide whether to finesse.</li>
    </ul>
    <p class="note">In notrump, the side that sets up its long suit first takes the rest. When the defence has found the right lead, holding up matters more than grabbing the ace.</p>`,
    defense: `<h3>Defence</h3>
    <p>The opening lead is chosen before dummy appears. Look at the suit partner bid, then at your own sequence.</p>
    <ul>
      <li>Against notrump, lead your longest suit. From a three-card sequence such as AKQ or KQJ, lead the top. Otherwise lead fourth best.</li>
      <li>Against a suit contract, prefer partner’s suit. Lead the top of a sequence, the king from KQ. A small singleton is sometimes right, hoping for a ruff later.</li>
      <li>Do not lead away from AQ, AJ, or KJ. That gives declarer a finesse.</li>
      <li>Do not lead a trump without a reason. Lead one when you think declarer wants to ruff a side suit.</li>
    </ul>
    <h3>Following suit</h3>
    <ul>
      <li>Second hand plays low. Keep the honour until you know what partner can do.</li>
      <li>Third hand plays high, the cheapest card that can win the trick.</li>
      <li>If partner is already winning the trick, play your lowest card.</li>
      <li>Cover an honour with an honour. Do not cover partner’s honour.</li>
      <li>Ruff when an opponent is about to win the trick. If partner is winning it, discard.</li>
    </ul>`,
    habits: `<h3>Habits that matter at this table</h3>
    <ul>
      <li>The first click lifts a card. The second click plays it. The hand you must play is the fan at the bottom of the screen.</li>
      <li>When you are declarer, dummy plays second. Those cards move into the bottom fan. Do not hunt for them across the table.</li>
      <li>When you are dummy, do not play. The cards stay face up and declarer plays both hands.</li>
      <li>Bid with game in mind. Game is 3NT, four of a major, or five of a minor. With an ordinary minor fit, think of 3NT first.</li>
      <li>Partner’s 1NT is 15–17 and balanced. 2♣ asks for a major. 2♦ and 2♥ are transfers.</li>
      <li>A double of a low suit bid is usually for takeout, asking partner to choose a suit, not a penalty double.</li>
      <li>After each trick, count the trumps still out and whether the ace and king of the key suit have gone.</li>
      <li>If the contract is already safe, cash winners. Finesse only when you still need a trick.</li>
    </ul>
    <p class="note">Press ? during the auction or the play to open this page. The robots wait until you close it. Esc closes it.</p>`,
  },
};

export function playbookOverlay(model: Model): string {
  const lang = model.lang;
  const text = copy(lang);
  const tab = model.guide;
  const labels = TAB_LABEL[lang];
  const nav = GUIDE_TABS.map((id) => {
    const on = id === tab ? " on" : "";
    return `<button type="button" class="${on.trim()}" data-action="guide" data-guide="${id}">${labels[id]}</button>`;
  }).join("");
  const eyebrow = lang === "zh" ? "打法说明书" : "How the cards are played";
  const title = lang === "zh" ? "怎么打这一手" : "Playing the hand";
  const intro =
    lang === "zh"
      ? "叫牌结束之后，胜负取决于计划、进手张和出牌次序。下面是这张桌上够用的打法。"
      : "After the auction, the result depends on the plan, the entries, and the order of the cards. This is enough technique for this table, not a complete textbook.";
  return `<div class="overlay" data-action="close-playbook">
    <article class="sheet rules guide" data-action="noop">
      <p class="eyebrow">${eyebrow}</p>
      <h2>${title}</h2>
      <p>${intro}</p>
      <div class="guide-nav">${nav}</div>
      ${CHAPTER[lang][tab]}
      <div class="sheet-actions">
        <button type="button" class="primary" data-action="close-playbook">${text.backToTable}</button>
      </div>
    </article>
  </div>`;
}
