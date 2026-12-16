import { projectText, webScore } from "./classify";
import type { Config } from "./config";
import type { Project } from "./types";

export type Verdict = { ok: true; score: number } | { ok: false; reason: string };

/** Signs that a post is not a real paid job or tries to move talks off the site. */
const RED_FLAGS: RegExp[] = [
  /\bunpaid\b/,
  /\bfor free\b/,
  /\bfree (test|trial) task\b/,
  /\bpay (a |the )?(registration|deposit|fee) to\b/,
  /\bcontact me (on|via|at) (telegram|whatsapp|skype|email)\b/,
  /\b(telegram|whatsapp)\s*[:@+]/,
  /\bdata entry\b/,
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
  if (p.language && p.language !== "en") return { ok: false, reason: `language ${p.language}` };

  const t = projectText(p);
  const all = `${t.title} ${t.body} ${t.jobs.join(" ")}`;

  const banned = cfg.exclude.find((w) => all.includes(w));
  if (banned) return { ok: false, reason: `excluded word: ${banned}` };
  if (RED_FLAGS.some((re) => re.test(all))) return { ok: false, reason: "red flag" };

  const bids = p.bid_stats?.bid_count ?? 0;
  if (bids > cfg.maxBids) return { ok: false, reason: `too many bids (${bids})` };

  const rate = rateOf(p);
  const top = usd(p.budget?.maximum ?? p.budget?.minimum, rate);
  if (p.type === "hourly") {
    if (top > 0 && top < cfg.minHourlyUsd) return { ok: false, reason: `hourly budget $${top.toFixed(0)}` };
  } else if (top > 0 && top < cfg.minBudgetUsd) {
    return { ok: false, reason: `budget $${top.toFixed(0)}` };
  }

  const score = webScore(p);
  if (score < 2) return { ok: false, reason: "not web development" };
  return { ok: true, score };
}
