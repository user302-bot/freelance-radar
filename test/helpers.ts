import type { Env, Project } from "../src/types";

export class MemoryKV {
  data = new Map<string, string>();
  puts = 0;
  statePuts = 0;
  async get(key: string, type?: string): Promise<unknown> {
    const v = this.data.get(key);
    if (v === undefined) return null;
    return type === "json" ? JSON.parse(v) : v;
  }
  async put(key: string, value: string, _opts?: unknown): Promise<void> {
    this.puts++;
    if (key === "state") this.statePuts++;
    this.data.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

export function makeEnv(extra: Partial<Env> = {}): Env & { STATE: MemoryKV } {
  return { STATE: new MemoryKV() as unknown as KVNamespace, TELEGRAM_BOT_TOKEN: "123:abc", ...extra } as Env & {
    STATE: MemoryKV;
  };
}

export const NOW = 1_797_400_000;

export function project(over: Partial<Project> = {}): Project {
  return {
    id: 1001,
    title: "Build a landing page for my SaaS in Next.js",
    seo_url: "nextjs/build-landing-page-saas",
    preview_description: "Need a modern responsive landing page with pricing section and contact form.",
    description: "Need a modern responsive landing page with pricing section and contact form. Design in Figma is ready.",
    type: "fixed",
    currency: { code: "USD", sign: "$", exchange_rate: 1 },
    budget: { minimum: 250, maximum: 750 },
    bid_stats: { bid_count: 12, bid_avg: 420 },
    time_submitted: NOW - 600,
    jobs: [
      { id: 1, name: "Next.js" },
      { id: 2, name: "Website Design" },
      { id: 3, name: "Graphic Design" },
    ],
    owner_id: 77,
    language: "en",
    frontend_project_status: "open",
    ...over,
  };
}

interface Call {
  url: string;
  body?: Record<string, unknown>;
  headers: Record<string, string>;
}

/** A fake fetch that answers Freelancer.com and Telegram, recording every call. */
export function fakeFetch(opts: {
  projects?: Project[];
  users?: Record<string, unknown>;
  freelancerStatus?: number;
  single?: Project;
  /** Answer to placing a bid: 200 by default. */
  bidStatus?: number;
}) {
  const calls: Call[] = [];
  let messageId = 500;
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body, headers });
    if (url.startsWith("https://api.telegram.org/")) {
      if (url.endsWith("/getMe")) return Response.json({ ok: true, result: { username: "radar_bot" } });
      if (url.endsWith("/sendMessage")) return Response.json({ ok: true, result: { message_id: ++messageId } });
      return Response.json({ ok: true, result: true });
    }
    if (opts.freelancerStatus && opts.freelancerStatus !== 200) {
      return Response.json(
        { status: "error", message: "You must be logged in", error_code: "NOT_AUTHENTICATED" },
        { status: opts.freelancerStatus },
      );
    }
    if (url.includes("/api/users/0.1/self/")) return Response.json({ status: "success", result: { id: 555 } });
    if (url.includes("/api/projects/0.1/bids/")) {
      if (opts.bidStatus && opts.bidStatus !== 200) {
        return Response.json({ status: "error", message: "You have used all your bids", error_code: "NO_BIDS" }, { status: opts.bidStatus });
      }
      return Response.json({ status: "success", result: { id: 9001 } });
    }
    if (/\/projects\/0\.1\/projects\/\d+\//.test(url)) {
      return Response.json({ status: "success", result: opts.single ?? opts.projects?.[0] });
    }
    return Response.json({
      status: "success",
      result: { projects: opts.projects ?? [], users: opts.users ?? {} },
    });
  }) as typeof fetch;
  return { fn, calls };
}

export function telegramCalls(calls: Call[], method: string) {
  return calls.filter((c) => c.url.startsWith("https://api.telegram.org/") && c.url.endsWith(`/${method}`));
}
