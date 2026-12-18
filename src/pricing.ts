import { classify, type KindInfo } from "./classify";
import { rateOf, usd } from "./filter";
import type { Project } from "./types";

export interface PriceAdvice {
  kind: KindInfo;
  type: "fixed" | "hourly";
  /** Amount to enter in the bid, in the project's currency. */
  amount: number;
  /** The same amount in US dollars. */
  amountUsd: number;
  /** Days to enter in the bid. */
  days: number;
  /** For hourly projects: likely total hours. */
  hours?: [number, number];
  /** What reaches you after Freelancer.com's fee, in US dollars (fixed projects only). */
  payoutUsd?: number;
  /** Short reasons in Russian. */
  why: string[];
  /** Warnings in Russian, such as a budget too low for the work. */
  warnings: string[];
  currencyCode: string;
  currencySign: string;
}

/** Round to a number that looks natural in a bid. */
export function niceRound(x: number): number {
  if (x <= 0) return 0;
  if (x < 20) return Math.round(x);
  if (x < 100) return Math.round(x / 5) * 5;
  if (x < 1000) return Math.round(x / 10) * 10;
  return Math.round(x / 50) * 50;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi);
}

/** Freelancer.com keeps 10% of a fixed-price project, and at least $5. */
export function fixedFee(amountUsd: number): number {
  return Math.max(amountUsd * 0.1, 5);
}

/** Freelancehunt prices compared with Freelancer.com ones for the same work. */
export const LOCAL_MARKET = 0.45;

const BELOW_AVERAGE = 0.9; // a little under the average bid while the profile has no reviews

export function advise(p: Project): PriceAdvice {
  const kind = classify(p);
  const rate = rateOf(p);
  const code = p.currency?.code ?? "USD";
  const sign = p.currency?.sign ?? "$";
  const minUsd = usd(p.budget?.minimum, rate);
  const maxUsd = usd(p.budget?.maximum, rate);
  const avgUsd = usd(p.bid_stats?.bid_avg, rate);
  const bids = p.bid_stats?.bid_count ?? 0;
  const why: string[] = [];
  const warnings: string[] = [];
  const fmt = (v: number) => `${sign}${Math.round(v / rate)}`.replace(/^([A-Z]{3}) (.*)$/, "$2 $1");
  // Ukrainian clients paying in hryvnias pay less than foreign ones for the same work.
  const local = p.source === "freelancehunt";
  const cheap = local && code === "UAH";
  const range: [number, number] = cheap ? [kind.usd[0] * LOCAL_MARKET, kind.usd[1] * LOCAL_MARKET] : kind.usd;

  if (p.type === "hourly") {
    let target = avgUsd > 0 ? avgUsd * BELOW_AVERAGE : 20;
    if (avgUsd > 0) why.push(`средняя ставка ${fmt(avgUsd)}/час у ${bids} фрилансеров, беру чуть ниже, пока нет отзывов`);
    else why.push(`ставок ещё нет, беру обычные ${fmt(20)}/час для начала`);
    if (minUsd > 0 || maxUsd > 0) {
      target = clamp(target, minUsd || 0, maxUsd || Infinity);
      why.push(`в пределах ставки клиента ${fmt(minUsd)}–${maxUsd ? fmt(maxUsd) : "…"}/час`);
    }
    if (maxUsd > 0 && maxUsd < 12) warnings.push("клиент платит мало за час, подумайте, стоит ли");
    const amountUsd = niceRound(target);
    return {
      kind,
      type: "hourly",
      amount: niceRound(amountUsd / rate),
      amountUsd,
      days: kind.days[1],
      hours: kind.hours,
      why,
      warnings,
      currencyCode: code,
      currencySign: sign,
    };
  }

  const ownMid = (range[0] + range[1]) / 2;
  let target: number;
  if (avgUsd > 0 && bids >= 3) {
    // Lean on the market, but not far from what this kind of work is worth.
    target = 0.7 * avgUsd * BELOW_AVERAGE + 0.3 * ownMid;
    why.push(`средняя ставка ${fmt(avgUsd)} у ${bids} фрилансеров, ставлю немного ниже, пока нет отзывов`);
  } else {
    target = ownMid;
    why.push(`для работы «${kind.label}» обычно ${fmt(range[0])}–${fmt(range[1])}`);
  }
  if (minUsd > 0 || maxUsd > 0) {
    // Freelancehunt shows one amount: the client's budget, which is a ceiling, not a floor.
    const lo = local ? 0 : minUsd || 0;
    const hi = maxUsd || Infinity;
    const clamped = clamp(target, lo, hi);
    const budget = local ? fmt(hi) : `${fmt(lo)}–${hi === Infinity ? "…" : fmt(hi)}`;
    if (clamped !== target) why.push(`подогнал под бюджет клиента ${budget}`);
    else why.push(`внутри бюджета клиента ${budget}`);
    target = clamped;
  }
  if (maxUsd > 0 && maxUsd < range[0]) {
    warnings.push(`бюджет мал для работы «${kind.label}», уточните объём до отклика`);
  }

  let amountUsd = niceRound(target);
  let amount = niceRound(amountUsd / rate);
  const cap = p.budget?.maximum ?? 0;
  if (cap > 0 && amount > cap) {
    amount = cap;
    amountUsd = Math.round(cap * rate);
  }
  const scaleDays = clamp((amountUsd - range[0]) / Math.max(1, range[1] - range[0]), 0, 1);
  const days = Math.round(kind.days[0] + scaleDays * (kind.days[1] - kind.days[0]));
  return {
    kind,
    type: "fixed",
    amount,
    amountUsd,
    days,
    payoutUsd: local ? undefined : Math.max(0, Math.round(amountUsd - fixedFee(amountUsd))),
    why,
    warnings,
    currencyCode: code,
    currencySign: sign,
  };
}
