import { areaScore, matchArea, projectText, type Area } from "./classify";
import type { Config } from "./config";
import type { Project } from "./types";

export type Verdict = { ok: true; score: number; area: Area } | { ok: false; reason: string };

/** Signs that a post is not a real paid job or tries to move talks off the site. */
const RED_FLAGS: RegExp[] = [
  /\bunpaid\b/,
  /\bfor free\b/,
  /\bfree (test|trial) task\b/,
  /\bpay (a |the )?(registration|deposit|fee) to\b/,
  /\bcontact me (on|via|at) (telegram|whatsapp|skype|email)\b/,
  /\b(telegram|whatsapp)\s*[:@+]/,
  /(?<![\p{L}])(безкоштовно|бесплатно|без оплати|без оплаты)(?![\p{L}])/u,
  /(пишіть|пишите|напишіть|напишите) (в|у) (телеграм|telegram|вайбер|viber|вотсап|whatsapp)/u,
];

/** Titles of low-paid routine work or of mass hiring rather than one project. */
const TITLE_FLAGS: RegExp[] = [
  /(?<![\p{L}])(вакансія|вакансия|набір|набор|в команду|у команду|постійна робота|постоянная работа)(?![\p{L}])/u,
  /\bdata entry\b/,
  /\bentry[- ]level\b/,
  /\bwork from home\b/,
  /\b(join our team|we are hiring|now hiring|hiring now)\b/,
  /\b[a-z]+(ers|ors|ists|ants|ians) (needed|wanted)\b/,
  /\b(multiple|various|all) languages\b/,
];

/** Schoolwork done for someone else to hand in as their own. */
const ACADEMIC = /\b(essays?|assignments?|homework|thesis|dissertations?|coursework|term papers?)\b|(?<![\p{L}])(курсов|диплом|реферат|контрольн|лабораторн|есе|эссе|дисертац|диссертац|магістерськ|магистерск)/u;

/** Signs that the post offers something (a service, a product) instead of hiring. */
const OFFER_TITLE: RegExp[] = [
  /^(продам|продаю|продається|продается|куплю|шукаю роботу|ищу работу|резюме)(?![\p{L}])/u,
  /^(sell|selling|for sale|buy)\b/,
  /\b(available for (hire|work)|hire me|open to work|looking for (a )?(job|work|projects?))\b/,
];
const OFFER_BODY: RegExp[] = [
  /\b(i am|i'm) an? (experienced|professional|senior|skilled|certified|expert|freelance)\b/,
  /^(an? )?experienced [a-z/ ]{3,60} (specialising|specializing|with \d+)/,
  /\bmy day-to-day work\b/,
  /\bi offer (my )?services\b/,
];

export function usd(amount: number | null | undefined, rate: number): number {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return 0;
  return amount * rate;
}

export function rateOf(p: Project): number {
  const r = p.currency?.exchange_rate;
  return typeof r === "number" && r > 0 ? r : 1;
}

/** Decide whether a project should be sent to Telegram. */
export function judge(p: Project, cfg: Config): Verdict {
  if (p.frontend_project_status && p.frontend_project_status !== "open") return { ok: false, reason: "not open" };
  const local = p.source === "freelancehunt";
  if (!local && p.language && p.language !== "en") return { ok: false, reason: `language ${p.language}` };
  if (p.only_for_plus) return { ok: false, reason: "only for Plus profiles" };
  if (p.remote_job) return { ok: false, reason: "job vacancy" };

  const t = projectText(p);
  const all = `${t.title} ${t.body} ${t.jobs.join(" ")}`;

  const banned = cfg.exclude.find((w) => all.includes(w));
  if (banned) return { ok: false, reason: `excluded word: ${banned}` };
  if (RED_FLAGS.some((re) => re.test(all))) return { ok: false, reason: "red flag" };
  if (TITLE_FLAGS.some((re) => re.test(t.title))) return { ok: false, reason: "routine work or mass hiring" };
  if (ACADEMIC.test(`${t.title} ${t.jobs.join(" ")}`)) return { ok: false, reason: "academic work" };
  const opening = t.body.trim().slice(0, 400);
  if (OFFER_TITLE.some((re) => re.test(t.title)) || OFFER_BODY.some((re) => re.test(opening))) {
    return { ok: false, reason: "offer, not a job" };
  }

  const bids = p.bid_stats?.bid_count ?? 0;
  if (bids > cfg.maxBids) return { ok: false, reason: `too many bids (${bids})` };

  const rate = rateOf(p);
  const top = usd(p.budget?.maximum ?? p.budget?.minimum, rate);
  if (p.type === "hourly") {
    if (top > 0 && top < cfg.minHourlyUsd) return { ok: false, reason: `hourly budget $${top.toFixed(0)}` };
  } else if (local) {
    const uah = top * cfg.uahPerUsd;
    if (top > 0 && uah < cfg.minBudgetUah) return { ok: false, reason: `budget ₴${uah.toFixed(0)}` };
  } else if (top > 0 && top < cfg.minBudgetUsd) {
    return { ok: false, reason: `budget $${top.toFixed(0)}` };
  }

  const area = matchArea(p);
  if (!area) return { ok: false, reason: "not work the bot looks for" };
  return { ok: true, score: areaScore(p, area), area };
}
