import type { Project } from "./types";

export type Kind = "fix" | "landing" | "website" | "shop" | "webapp";

export interface KindInfo {
  kind: Kind;
  /** Russian name shown in Telegram. */
  label: string;
  /** Usual fixed price range in US dollars for a new freelancer. */
  usd: [number, number];
  /** Usual delivery time in days. */
  days: [number, number];
  /** Usual effort in hours, for hourly projects. */
  hours: [number, number];
}

export const KINDS: Record<Kind, KindInfo> = {
  fix: { kind: "fix", label: "правка или доработка", usd: [40, 150], days: [1, 2], hours: [3, 8] },
  landing: { kind: "landing", label: "лендинг", usd: [150, 400], days: [3, 5], hours: [12, 25] },
  website: { kind: "website", label: "сайт на несколько страниц", usd: [300, 900], days: [5, 10], hours: [25, 60] },
  shop: { kind: "shop", label: "интернет-магазин", usd: [700, 1800], days: [10, 20], hours: [50, 120] },
  webapp: { kind: "webapp", label: "веб-приложение", usd: [900, 3000], days: [14, 30], hours: [80, 200] },
};

const KIND_WORDS: Record<Kind, RegExp[]> = {
  fix: [/\bfix(es|ing)?\b/, /\bbugs?\b/, /\btweaks?\b/, /\bsmall (changes|updates?|edits?)\b/, /\bissues?\b/, /\bnot working\b/, /\bminor\b/],
  landing: [/\blanding( page)?\b/, /\bone[- ]page\b/, /\bsingle[- ]page (site|website)\b/, /\bsales page\b/],
  website: [/\bwebsites?\b/, /\bweb ?site\b/, /\bportfolio\b/, /\bcompany site\b/, /\bbusiness site\b/, /\bredesign\b/],
  shop: [/\be-?commerce\b/, /\bonline (store|shop)\b/, /\bcart\b/, /\bcheckout\b/, /\bstripe\b/, /\bproduct catalog(ue)?\b/],
  webapp: [
    /\bweb ?app(lication)?s?\b/,
    /\bdashboard\b/,
    /\bsaas\b/,
    /\badmin panel\b/,
    /\bfull[- ]?stack\b/,
    /\bcrm\b/,
    /\bportal\b/,
    /\bplatform\b/,
    /\bmvp\b/,
    /\bbackend\b/,
    /\brest api\b/,
  ],
};

/** Words that show the job is web development the bot is meant to find. */
const WEB_WORDS: RegExp[] = [
  /\bweb ?sites?\b/,
  /\blanding\b/,
  /\breact(\.?js)?\b/,
  /\bnext\.?js\b/,
  /\bvue(\.?js)?\b/,
  /\bfront[- ]?end\b/,
  /\bfull[- ]?stack\b/,
  /\bweb ?app(lication)?s?\b/,
  /\bweb development\b/,
  /\bweb design\b/,
  /\bhtml5?\b/,
  /\bcss3?\b/,
  /\btailwind\b/,
  /\btypescript\b/,
  /\bnode\.?js\b/,
  /\bjavascript\b/,
  /\bsaas\b/,
  /\bdashboard\b/,
  /\bfigma to (html|react|code)\b/,
  /\bresponsive\b/,
];

const WEB_JOBS = [
  "website design",
  "web development",
  "html",
  "html5",
  "css",
  "javascript",
  "react.js",
  "next.js",
  "node.js",
  "typescript",
  "frontend development",
  "front end development",
  "full stack development",
  "landing pages",
  "web design",
  "vue.js",
  "tailwind css",
  "web application",
];

export function projectText(p: Project): { title: string; body: string; jobs: string[] } {
  return {
    title: (p.title ?? "").toLowerCase(),
    body: `${p.description ?? ""} ${p.preview_description ?? ""}`.toLowerCase(),
    jobs: (p.jobs ?? []).map((j) => (j?.name ?? "").toLowerCase()).filter(Boolean),
  };
}

function hits(res: RegExp[], text: string): number {
  return res.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
}

/** Skills that on their own mean the job is building a site or a web app. */
const CORE_JOBS = [
  "website design",
  "web development",
  "html",
  "html5",
  "css",
  "react.js",
  "next.js",
  "frontend development",
  "front end development",
  "full stack development",
  "landing pages",
  "web design",
  "vue.js",
  "tailwind css",
  "web application",
];

/** How strongly the project looks like web development; 0 means not at all. */
export function webScore(p: Project): number {
  const t = projectText(p);
  return hits(WEB_WORDS, t.title) * 3 + hits(WEB_WORDS, t.body) + t.jobs.filter((j) => WEB_JOBS.includes(j)).length * 2;
}

/**
 * Whether this is a web development job. A mention of a website in the text is
 * not enough (writers and sales jobs mention them too): the title must be about
 * web work, or most of the listed skills must be web skills.
 */
export function isWebJob(p: Project): boolean {
  const t = projectText(p);
  const web = t.jobs.filter((j) => WEB_JOBS.includes(j)).length;
  const core = t.jobs.filter((j) => CORE_JOBS.includes(j)).length;
  const share = t.jobs.length ? web / t.jobs.length : 0;
  const titleHit = hits(WEB_WORDS, t.title) > 0;
  if (titleHit && (t.jobs.length === 0 || web > 0)) return true;
  return core > 0 && share >= 0.5;
}

/** The web skills this project asks for, as named on Freelancer.com. */
export function matchedSkills(p: Project): string[] {
  return (p.jobs ?? []).map((j) => j.name).filter((n) => WEB_JOBS.includes(n.toLowerCase()));
}

/** Guess what kind of job this is, to price it. */
export function classify(p: Project): KindInfo {
  const t = projectText(p);
  const order: Kind[] = ["webapp", "shop", "website", "landing", "fix"];
  let best: Kind = "website";
  let bestScore = -1;
  for (const kind of order) {
    const score = hits(KIND_WORDS[kind], t.title) * 3 + hits(KIND_WORDS[kind], t.body);
    if (score > bestScore) {
      best = kind;
      bestScore = score;
    }
  }
  // A small fix named in the title wins over the size of the site it is on.
  if (hits(KIND_WORDS.fix, t.title) > 0 && !/\b(build|create|develop|new|from scratch)\b/.test(t.title)) {
    best = "fix";
  }
  if (bestScore <= 0) best = "website";
  return KINDS[best];
}
