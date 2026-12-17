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
  "вордпрес",
  "тильда",
  "тільда",
  "opencart",
  "опенкарт",
  "1с",
  "1c",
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

export type SourceName = "freelancer" | "freelancehunt";

export interface Config {
  source: SourceName;
  queries: string[];
  exclude: string[];
  minBudgetUsd: number;
  minHourlyUsd: number;
  maxBids: number;
  maxPerRun: number;
  signature: string;
  signatureLocal: string;
  /** Workers AI model that writes proposals, or "" to use the templates. */
  aiModel: string;
  apiBase: string;
  fhApiBase: string;
  minBudgetUah: number;
  uahPerUsd: number;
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

function pickSource(env: Env): SourceName {
  const s = (env.SOURCE ?? "").trim().toLowerCase();
  if (s === "freelancer" || s === "freelancehunt") return s;
  return hasSecret(env.FREELANCEHUNT_TOKEN) ? "freelancehunt" : "freelancer";
}

export function readConfig(env: Env): Config {
  return {
    source: pickSource(env),
    queries: list(env.SEARCH_QUERIES, DEFAULT_QUERIES),
    exclude: list(env.EXCLUDE_WORDS, DEFAULT_EXCLUDE),
    minBudgetUsd: num(env.MIN_BUDGET_USD, 30),
    minHourlyUsd: num(env.MIN_HOURLY_USD, 10),
    maxBids: num(env.MAX_BIDS, 80),
    maxPerRun: Math.max(1, Math.min(20, num(env.MAX_PER_RUN, 8))),
    signature: (env.SIGNATURE ?? "").trim() || "Dima",
    signatureLocal: (env.SIGNATURE_LOCAL ?? "").trim() || "Дмитро",
    aiModel: aiModel(env.AI_MODEL),
    apiBase: (env.FREELANCER_API_BASE ?? "").trim().replace(/\/+$/, "") || "https://www.freelancer.com",
    fhApiBase: (env.FREELANCEHUNT_API_BASE ?? "").trim().replace(/\/+$/, "") || "https://api.freelancehunt.com",
    minBudgetUah: num(env.MIN_BUDGET_UAH, 500),
    uahPerUsd: Math.max(1, num(env.UAH_PER_USD, 42)),
  };
}

/** A secret counts as set only when it holds real text (not blank or "-"). */
export function hasSecret(value: string | undefined): value is string {
  return !!value && value.trim() !== "" && value.trim() !== "-";
}

export function tgBase(env: Env): string {
  return (env.TELEGRAM_API_BASE ?? "").trim().replace(/\/+$/, "") || "https://api.telegram.org";
}

export const DEFAULT_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

function aiModel(v: string | undefined): string {
  const m = (v ?? "").trim();
  if (m.toLowerCase() === "off") return "";
  return m || DEFAULT_AI_MODEL;
}
