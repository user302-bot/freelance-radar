import { hasSecret, type Config } from "./config";
import type { Env, Owner, Project } from "./types";

export class FreelancerError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "FreelancerError";
  }
}

export interface SearchResult {
  projects: Project[];
  owners: Map<number, Owner>;
}

type FetchFn = typeof fetch;

function headers(env: Env): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "freelance-radar/1.0",
  };
  if (hasSecret(env.FREELANCER_TOKEN)) h["Freelancer-OAuth-V1"] = env.FREELANCER_TOKEN.trim();
  return h;
}

/** Details asked for on every project request. */
function detailParams(p: URLSearchParams): void {
  p.set("full_description", "true");
  p.set("job_details", "true");
  p.set("user_details", "true");
  p.set("user_country_details", "true");
  p.set("user_employer_reputation", "true");
  p.set("compact", "true");
}

async function getJson(fetchFn: FetchFn, url: string, env: Env, post?: unknown): Promise<Record<string, unknown>> {
  const init: RequestInit = post === undefined
    ? { headers: headers(env) }
    : { method: "POST", headers: { ...headers(env), "Content-Type": "application/json" }, body: JSON.stringify(post) };
  const res = await fetchFn(url, init);
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Body was not JSON; handled below by the status check.
  }
  if (!res.ok || body.status === "error") {
    const code = typeof body.error_code === "string" ? body.error_code : undefined;
    const msg = typeof body.message === "string" ? body.message : `HTTP ${res.status}`;
    throw new FreelancerError(msg, res.status, code);
  }
  return body;
}

function readOwners(users: unknown): Map<number, Owner> {
  const owners = new Map<number, Owner>();
  if (!users || typeof users !== "object") return owners;
  for (const [key, raw] of Object.entries(users as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const u = raw as Record<string, any>;
    const id = Number(u.id ?? key);
    const country = u.location?.country?.name ?? undefined;
    const entire = u.employer_reputation?.entire_history;
    owners.set(id, {
      country: typeof country === "string" ? country : undefined,
      rating: typeof entire?.overall === "number" ? entire.overall : undefined,
      reviews: typeof entire?.reviews === "number" ? entire.reviews : undefined,
    });
  }
  return owners;
}

function readProjects(raw: unknown): Project[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is Project =>
      !!p && typeof p === "object" && typeof (p as Project).id === "number" && typeof (p as Project).title === "string",
  );
}

/** Active projects matching one search phrase, newest first. */
export async function searchActive(
  env: Env,
  cfg: Config,
  query: string,
  fromTime: number | undefined,
  fetchFn: FetchFn = (...a) => fetch(...a),
): Promise<SearchResult> {
  const p = new URLSearchParams();
  p.set("query", query);
  p.set("limit", "50");
  p.set("sort_field", "time_updated");
  p.append("project_types[]", "fixed");
  p.append("project_types[]", "hourly");
  if (fromTime) p.set("from_time", String(Math.floor(fromTime)));
  detailParams(p);
  const body = await getJson(fetchFn, `${cfg.apiBase}/api/projects/0.1/projects/active/?${p}`, env);
  const result = (body.result ?? {}) as Record<string, unknown>;
  return { projects: readProjects(result.projects), owners: readOwners(result.users) };
}

/** One project by id, with fresh bid numbers. */
export async function getProject(
  env: Env,
  cfg: Config,
  id: number,
  fetchFn: FetchFn = (...a) => fetch(...a),
): Promise<{ project: Project; owner?: Owner }> {
  const p = new URLSearchParams();
  detailParams(p);
  const body = await getJson(fetchFn, `${cfg.apiBase}/api/projects/0.1/projects/${id}/?${p}`, env);
  const result = body.result as Record<string, unknown> | undefined;
  // The single-project answer is the project itself; some versions wrap it.
  const raw = (result && "project" in result ? result.project : result) as Project | undefined;
  if (!raw || typeof raw.id !== "number") throw new FreelancerError("Project not found", 404);
  const owners = readOwners((result as Record<string, unknown>)?.users);
  return { project: raw, owner: raw.owner_id !== undefined ? owners.get(raw.owner_id) : undefined };
}

export function projectUrl(project: Project, cfg: Config): string {
  if (project.seo_url) return `${cfg.apiBase}/projects/${project.seo_url}`;
  return `${cfg.apiBase}/projects/${project.id}`;
}

/** The id of the Freelancer.com user the token belongs to. */
export async function getSelfId(env: Env, cfg: Config, fetchFn: FetchFn = (...a) => fetch(...a)): Promise<number> {
  const body = await getJson(fetchFn, `${cfg.apiBase}/api/users/0.1/self/?compact=true`, env);
  const id = (body.result as Record<string, unknown> | undefined)?.id;
  if (typeof id !== "number") throw new FreelancerError("Could not read your user id", 500);
  return id;
}

export interface BidInput {
  projectId: number;
  bidderId: number;
  /** In the project's currency; per hour for hourly projects. */
  amount: number;
  /** Delivery time in days. */
  period: number;
  description: string;
}

/** Place a bid (a proposal) on a project. Only ever called after the user presses Send. */
export async function placeBid(env: Env, cfg: Config, bid: BidInput, fetchFn: FetchFn = (...a) => fetch(...a)): Promise<number | undefined> {
  const body = await getJson(fetchFn, `${cfg.apiBase}/api/projects/0.1/bids/`, env, {
    project_id: bid.projectId,
    bidder_id: bid.bidderId,
    amount: bid.amount,
    period: bid.period,
    milestone_percentage: 100,
    description: bid.description,
  });
  const id = (body.result as Record<string, unknown> | undefined)?.id;
  return typeof id === "number" ? id : undefined;
}
