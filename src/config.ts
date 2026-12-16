import type { Env } from "./types";

export const DEFAULT_QUERIES = [
  "website",
  "landing page",
  "react",
  "web app",
  "article",
  "copywriting",
  "translation",
  "scraping",
  "python",
  "automation",
  "bot",
  "chatbot",
  "excel",
  "data",
];

export const DEFAULT_EXCLUDE = [
  "wordpress",
  "woocommerce",
  "elementor",
  "shopify",
  "wix",
  "squarespace",
  "webflow",
  "tilda",
  "joomla",
  "drupal",
  "magento",
];

export interface Config {
  queries: string[];
  exclude: string[];
  minBudgetUsd: number;
  minHourlyUsd: number;
  maxBids: number;
  maxPerRun: number;
  signature: string;
  apiBase: string;
}

function list(value: string | undefined, fallback: string[]): string[] {
  if (value === undefined || value.trim() === "") return fallback;
  return value
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function readConfig(env: Env): Config {
  return {
    queries: list(env.SEARCH_QUERIES, DEFAULT_QUERIES),
    exclude: list(env.EXCLUDE_WORDS, DEFAULT_EXCLUDE),
    minBudgetUsd: num(env.MIN_BUDGET_USD, 30),
    minHourlyUsd: num(env.MIN_HOURLY_USD, 10),
    maxBids: num(env.MAX_BIDS, 80),
    maxPerRun: Math.max(1, Math.min(20, num(env.MAX_PER_RUN, 8))),
    signature: (env.SIGNATURE ?? "").trim() || "Dima",
    apiBase: (env.FREELANCER_API_BASE ?? "").trim().replace(/\/+$/, "") || "https://www.freelancer.com",
  };
}

/** A secret counts as set only when it holds real text (not blank or "-"). */
export function hasSecret(value: string | undefined): value is string {
  return !!value && value.trim() !== "" && value.trim() !== "-";
}

export function tgBase(env: Env): string {
  return (env.TELEGRAM_API_BASE ?? "").trim().replace(/\/+$/, "") || "https://api.telegram.org";
}
