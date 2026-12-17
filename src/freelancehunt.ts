import { hasSecret, type Config } from "./config";
import type { Env, Project } from "./types";

/**
 * Freelancehunt API v2 (https://apidocs.freelancehunt.com). Every request needs
 * a personal token from freelancehunt.com/my/api2, sent as a Bearer token.
 */

export class FreelancehuntError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "FreelancehuntError";
  }
}

type FetchFn = typeof fetch;

/** How many pages of new projects to read in one check at most. */
const MAX_PAGES = 3;

function errorMessage(body: Record<string, any>, status: number): string {
  const err = body?.error ?? body?.errors?.[0];
  const text = err?.detail ?? err?.title ?? body?.message;
  return typeof text === "string" && text ? text : `HTTP ${status}`;
}

async function call(
  env: Env,
  cfg: Config,
  fetchFn: FetchFn,
  path: string,
  post?: unknown,
): Promise<Record<string, any>> {
  if (!hasSecret(env.FREELANCEHUNT_TOKEN)) throw new FreelancehuntError("No Freelancehunt token", 401);
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${env.FREELANCEHUNT_TOKEN.trim()}`,
    "User-Agent": "freelance-radar/1.0",
  };
  const init: RequestInit =
    post === undefined
      ? { headers }
      : { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(post) };
  const res = await fetchFn(`${cfg.fhApiBase}/v2${path}`, init);
  let body: Record<string, any> = {};
  try {
    body = (await res.json()) as Record<string, any>;
  } catch {
    // handled below
  }
  if (!res.ok || body?.error || (Array.isArray(body?.errors) && body.errors.length)) {
    throw new FreelancehuntError(errorMessage(body, res.status), res.status);
  }
  return body;
}

function seconds(iso: unknown): number | undefined {
  if (typeof iso !== "string") return undefined;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor(t / 1000) : undefined;
}

function stripHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Ukrainian letters mean the post is in Ukrainian; otherwise it is most likely Russian. */
export function detectLanguage(text: string): "uk" | "ru" | "en" {
  if (/[іїєґ]/i.test(text)) return "uk";
  if (/[а-яё]/i.test(text)) return "ru";
  return "en";
}

/** Turn one project from the API into the shape the rest of the bot uses. */
export function toProject(raw: Record<string, any>, cfg: Config): Project | null {
  const id = Number(raw?.id);
  const a = raw?.attributes ?? {};
  if (!Number.isFinite(id) || typeof a.name !== "string") return null;
  const description = typeof a.description === "string" ? a.description : stripHtml(String(a.description_html ?? ""));
  const amount = typeof a.budget?.amount === "number" ? a.budget.amount : Number(a.budget?.amount) || null;
  const code = typeof a.budget?.currency === "string" ? a.budget.currency.toUpperCase() : "UAH";
  const rate = code === "USD" ? 1 : code === "EUR" ? 1.08 : 1 / cfg.uahPerUsd;
  const sign = code === "USD" ? "$" : code === "EUR" ? "€" : "₴";
  const statusName = String(a.status?.name ?? "").toLowerCase();
  const closed = /закрыт|закрит|выполн|викон|closed|complete/.test(statusName);
  return {
    id,
    source: "freelancehunt",
    title: a.name,
    description,
    type: "fixed",
    currency: { code, sign, exchange_rate: rate },
    budget: amount ? { minimum: amount, maximum: amount } : undefined,
    bid_stats: { bid_count: Number(a.bid_count) || 0 },
    time_submitted: seconds(a.published_at),
    jobs: Array.isArray(a.skills) ? a.skills.map((s: any) => ({ id: Number(s?.id) || 0, name: String(s?.name ?? "") })) : [],
    owner_id: typeof a.employer?.id === "number" ? a.employer.id : undefined,
    language: detectLanguage(`${a.name} ${description}`),
    frontend_project_status: closed ? "closed" : "open",
    url: typeof raw?.links?.self?.web === "string" ? raw.links.self.web : undefined,
    only_for_plus: a.is_only_for_plus === true,
    remote_job: a.is_remote_job === true,
    safe_type: typeof a.safe_type === "string" ? a.safe_type : null,
  };
}

/** New open projects, newest first, read page by page until older than fromTime. */
export async function fhSearch(env: Env, cfg: Config, fromTime: number | undefined, fetchFn: FetchFn): Promise<Project[]> {
  const out: Project[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await call(env, cfg, fetchFn, `/projects?page%5Bnumber%5D=${page}`);
    const list = Array.isArray(body.data) ? body.data : [];
    const projects = list.map((r: Record<string, any>) => toProject(r, cfg)).filter((p: Project | null): p is Project => !!p);
    out.push(...projects);
    const oldest = Math.min(...projects.map((p: Project) => p.time_submitted ?? Infinity));
    if (!projects.length || !body.links?.next || (fromTime && oldest < fromTime)) break;
  }
  return out;
}

export async function fhGetProject(env: Env, cfg: Config, id: number, fetchFn: FetchFn): Promise<Project> {
  const body = await call(env, cfg, fetchFn, `/projects/${id}`);
  const p = toProject(body.data ?? {}, cfg);
  if (!p) throw new FreelancehuntError("Project not found", 404);
  return p;
}

/** Average of the visible bids in the project's currency, if any. */
export async function fhAverageBid(env: Env, cfg: Config, p: Project, fetchFn: FetchFn): Promise<number | undefined> {
  const body = await call(env, cfg, fetchFn, `/projects/${p.id}/bids`);
  const code = p.currency?.code ?? "UAH";
  const amounts = (Array.isArray(body.data) ? body.data : [])
    .map((b: Record<string, any>) => b?.attributes?.budget)
    .filter((b: any) => b && typeof b.amount === "number" && b.amount > 0 && String(b.currency ?? "").toUpperCase() === code)
    .map((b: any) => b.amount as number);
  if (!amounts.length) return undefined;
  return amounts.reduce((s: number, x: number) => s + x, 0) / amounts.length;
}

export interface FhBid {
  projectId: number;
  amount: number;
  currency: string;
  days: number;
  comment: string;
  safeType: string | null;
}

/** Place a bid. Only ever called after the user presses Send. */
export async function fhPlaceBid(env: Env, cfg: Config, bid: FhBid, fetchFn: FetchFn): Promise<void> {
  await call(env, cfg, fetchFn, `/projects/${bid.projectId}/bids`, {
    days: bid.days,
    budget: { amount: bid.amount, currency: bid.currency },
    safe_type: bid.safeType,
    comment: bid.comment,
  });
}
