import type { Phase, GuideTab, Model } from "./model";
import type { PlayState } from "../engine/types";

export const GUIDE_TABS = ["plan", "trump", "nt", "defense", "habits"] as const;
export type { GuideTab };

const TAB_LABEL: Record<GuideTab, string> = {
  plan: "做庄",
  trump: "有将",
  nt: "无将",
  defense: "防守",
  habits: "实践",
};

/** Which chapter is useful for the seat and contract in front of the player. */
export function suggestedGuide(state: {
  phase: Phase;
  play: PlayState | null;
}): GuideTab {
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

function chapter(tab: GuideTab): string {
  if (tab === "plan") {
    return `<h3>先计划，再出第一张牌</h3>
    <p>明手放下来之后，先不要急着拿大牌。用几秒钟把两手牌当成一副牌来看。</p>
    <ol>
      <li>数赢墩。A 和必能拿下的 K 算进去。定约要的墩数是 6 加叫到的阶数，比如 4♥ 要 10 墩。</li>
      <li>数还差几墩。差的墩从长套树立、将吃、或者飞牌里来。</li>
      <li>找进手张。下一张牌要从哪一手出，那一手就得有办法拿到出牌权。</li>
      <li>决定输墩什么时候输。能站住的输墩早输；会把出牌权送给对方长套的输墩晚输。</li>
    </ol>
    <p class="note">定约已经够了就别再冒险。多一个超墩通常不值得用成局或定约去换。</p>`;
  }
  if (tab === "trump") {
    return `<h3>有将定约</h3>
    <p>多数时候先清将。对手手里还有将牌，你的边花赢墩就可能被将吃掉。</p>
    <ul>
      <li>先清将的例外：你需要立刻将吃才能做够墩；两手都短、适合交叉将吃；或者将牌要飞，飞的那张还不能现在打。</li>
      <li>从将牌短的一手开始打将，长的一手留着进手。不要在长将那一手连续拔，把短的一手堵死。</li>
      <li>边花同样从短的一手拿大牌，长套留在还能回来的那一手。</li>
      <li>有单张或双张、对面有将牌时，先送掉输墩，再将吃，往往比先清将多一墩。</li>
      <li>将牌飞牌：AQ 对面是小牌，从小牌那一手出，下一手不出现 K 就放 Q。将牌很长、外面只剩一两张时，直接打 A 让 K 掉下来常常更安全。</li>
    </ul>
    <p class="note">飞牌之前先问一句：这一飞如果输了，定约还在不在。不在，就找不飞的打法。</p>`;
  }
  if (tab === "nt") {
    return `<h3>无将定约</h3>
    <p>无将没有将吃。墩的来源是顶张，加上一套能树立起来的长牌。</p>
    <ul>
      <li>先数顶张，再选最长、最容易立住的边花。4♥ 那种高花成局不要拿来打无将；3NT 只要 9 墩。</li>
      <li>树立长套时从短的一手打。短的一手的大牌先拿掉，长的一手才不会堵住。</li>
      <li>忍让。对手攻出一套长牌时，庄家常常忍到第三轮再拿 A，让另一家断了这门花色，以后进不了手。</li>
      <li>进手张要留给“下一步必须由那一手出牌”的时候。只剩一张进手牌时，不要拿去拿一个无关紧要的赢墩。</li>
      <li>飞牌的方向和对有将一样：把出牌权放在大牌组合的对面，让后出的那一手决定上不上 Q 或 J。</li>
    </ul>
    <p class="note">无将里，谁的长套先立住，谁就拿超墩。防守攻得对的时候，忍让比急着拿 A 更重要。</p>`;
  }
  if (tab === "defense") {
    return `<h3>防守</h3>
    <p>首攻在明手摊开之前就定了。看同伴叫过什么，再看自己的连张。</p>
    <ul>
      <li>对无将：从自己最长的套出牌。有 AKQ、KQJ 这类三张连张，出最大的；否则出第四张。</li>
      <li>对有将：优先出同伴叫过的花色。有连张出顶张，比如从 KQ 出 K，从 QJ10 出 Q。单张小牌有时可以打，希望以后用将吃回来。</li>
      <li>不要主动从 AQ、AJ、KJ 这种组合出小牌，那是把飞牌送给庄家。</li>
      <li>没有明确的好花色时，无将不要出将牌；有将时，只有当你判断庄家要靠边花将吃，才考虑攻将。</li>
    </ul>
    <h3>跟牌</h3>
    <ul>
      <li>第二家出小。还不知道同伴能出什么时，先留着大牌。</li>
      <li>第三家出大。同伴出小、你在第三家，用最小的能赢的牌去争这一墩。</li>
      <li>同伴已经在赢这一墩，出最小的牌，把大牌留到下一轮。</li>
      <li>大牌盖大牌。对手打出 Q，你有 K 就考虑盖；不要盖同伴打出的大牌。</li>
      <li>缺门可以将吃，但只在对手正要赢这一墩的时候。同伴已经赢了，垫掉废牌，不要把同伴的赢墩将吃掉。</li>
    </ul>`;
  }
  return `<h3>这张桌上用得上的习惯</h3>
    <ul>
      <li>点一张牌是选中，它会抬起来；再点一次才打出去。拿不准就先抬起来看。</li>
      <li>你是明手时不要出牌。牌面朝上，庄家打你这一手，也打他自己那一手。</li>
      <li>叫牌按成局来想，不按超墩来想。没局时做成局大约是部分定约的两倍以上；有局时罚分也更重，别为了争叫把定约送到 5 阶。</li>
      <li>无将成局是 3NT，高花是 4，低花是 5。低花有将而没有超值的牌力时，先想 3NT。</li>
      <li>同伴的 1NT 是 15–17 点、平均牌型。2♣ 问高花，2♦ 和 2♥ 是转叫。你不按这个叫，机器人仍会按这个来理解。</li>
      <li>低阶花色的加倍是技术性加倍，要同伴选花色，不是惩罚。惩罚性的通过，是你在对方的将牌里真的有长度。</li>
      <li>每一墩打完，数两件事：这门将牌外面还剩几张，关键的 A 和 K 出过没有。</li>
      <li>定约已经做成，就拿稳赢墩。还差一墩，再去飞；不要反过来。</li>
      <li>同一副牌可以用开局时的种子重发。打完看四家明牌，比再抢一副新牌更长进。</li>
    </ul>
    <p class="note">按 ? 可以在叫牌或出牌时打开这一页。机器人会等你合上再继续。Esc 合上。</p>`;
}

export function playbookOverlay(model: Model): string {
  const tab = model.guide;
  const nav = GUIDE_TABS.map((id) => {
    const on = id === tab ? " on" : "";
    return `<button type="button" class="${on.trim()}" data-action="guide" data-guide="${id}">${TAB_LABEL[id]}</button>`;
  }).join("");
  return `<div class="overlay" data-action="close-playbook">
    <article class="sheet rules guide" data-action="noop">
      <p class="eyebrow">打法说明书</p>
      <h2>怎么打这一手</h2>
      <p>叫牌结束之后，胜负取决于计划、进手张和出牌的次序。下面是这张桌上够用的打法，不是一套完整的牌理。</p>
      <div class="guide-nav">${nav}</div>
      ${chapter(tab)}
      <div class="sheet-actions">
        <button type="button" class="primary" data-action="close-playbook">回到牌桌</button>
      </div>
    </article>
  </div>`;
}
