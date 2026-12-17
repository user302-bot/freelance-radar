import { hasSecret, type Config } from "./config";
import { FreelancehuntError, fhAverageBid, fhGetProject, fhSearch } from "./freelancehunt";
import { FreelancerError, getProject, projectUrl, searchActive } from "./freelancer";
import { advise, type PriceAdvice } from "./pricing";
import { draftProposal } from "./proposal";
import { draftLocalProposal } from "./proposal-local";
import type { Env, Owner, Project } from "./types";

/** Everything that differs between Freelancer.com and Freelancehunt, in one place. */

type FetchFn = typeof fetch;

export function siteName(cfg: Config): string {
  return cfg.source === "freelancehunt" ? "Freelancehunt" : "Freelancer.com";
}

export function canSend(env: Env, cfg: Config): boolean {
  return cfg.source === "freelancehunt" ? hasSecret(env.FREELANCEHUNT_TOKEN) : hasSecret(env.FREELANCER_TOKEN);
}

export function tokenName(cfg: Config): string {
  return cfg.source === "freelancehunt" ? "FREELANCEHUNT_TOKEN" : "FREELANCER_TOKEN";
}

export function urlOf(p: Project, cfg: Config): string {
  if (p.source === "freelancehunt") return p.url ?? "https://freelancehunt.com/projects";
  return projectUrl(p, cfg);
}

export function proposalFor(p: Project, price: PriceAdvice, cfg: Config): string {
  return p.source === "freelancehunt" ? draftLocalProposal(p, price, cfg.signatureLocal) : draftProposal(p, price, cfg.signature);
}

/** Errors that mean "stop asking for now": bad token or too many requests. */
export function isStopError(err: unknown): boolean {
  return (err instanceof FreelancerError || err instanceof FreelancehuntError) && [401, 403, 429].includes(err.status);
}

export function errorText(err: unknown): string {
  if (err instanceof FreelancehuntError) {
    if (err.status === 401 || err.status === 403) {
      return "Freelancehunt не принял ключ доступа. Проверьте секрет FREELANCEHUNT_TOKEN в настройках Worker (ключ берётся на freelancehunt.com/my/api2), и я продолжу.";
    }
    if (err.status === 429) return "Freelancehunt просит делать запросы реже. Попробую позже.";
    return `Freelancehunt ответил ошибкой: ${err.message}`;
  }
  if (err instanceof FreelancerError) {
    if (err.status === 401 || err.status === 403) {
      return "Freelancer.com не пускает без ключа доступа. Добавьте секрет FREELANCER_TOKEN в настройках Worker (как в инструкции), и я продолжу.";
    }
    if (err.status === 429) return "Freelancer.com просит делать запросы реже. Попробую позже.";
    return `Freelancer.com ответил ошибкой: ${err.message}`;
  }
  return `Ошибка: ${err instanceof Error ? err.message : String(err)}`;
}

export interface SearchResult {
  projects: Map<number, Project>;
  owners: Map<number, Owner>;
  ok: number;
  error?: string;
}

export async function searchNew(env: Env, cfg: Config, fromTime: number, fetchFn: FetchFn): Promise<SearchResult> {
  const out: SearchResult = { projects: new Map(), owners: new Map(), ok: 0 };
  if (cfg.source === "freelancehunt") {
    try {
      for (const p of await fhSearch(env, cfg, fromTime, fetchFn)) out.projects.set(p.id, p);
      out.ok = 1;
    } catch (err) {
      out.error = errorText(err);
    }
    return out;
  }
  for (const q of cfg.queries) {
    try {
      const res = await searchActive(env, cfg, q, fromTime, fetchFn);
      out.ok++;
      for (const p of res.projects) if (!out.projects.has(p.id)) out.projects.set(p.id, p);
      for (const [id, o] of res.owners) out.owners.set(id, o);
    } catch (err) {
      out.error = errorText(err);
      if (isStopError(err)) break;
    }
  }
  return out;
}

/** Freelancehunt's list has no average bid, so read it for projects about to be sent. */
export async function enrich(env: Env, cfg: Config, p: Project, fetchFn: FetchFn): Promise<void> {
  if (p.source !== "freelancehunt" || !(p.bid_stats?.bid_count ?? 0)) return;
  try {
    const avg = await fhAverageBid(env, cfg, p, fetchFn);
    if (avg) p.bid_stats = { ...p.bid_stats, bid_avg: avg };
  } catch {
    // the price advice works without it
  }
}

export async function fetchOne(env: Env, cfg: Config, id: number, fetchFn: FetchFn): Promise<Project> {
  if (cfg.source === "freelancehunt") {
    const p = await fhGetProject(env, cfg, id, fetchFn);
    await enrich(env, cfg, p, fetchFn);
    return p;
  }
  return (await getProject(env, cfg, id, fetchFn)).project;
}

export { advise };
