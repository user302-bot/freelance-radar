import type { Project } from "./types";

/** The areas of work the bot looks for: everything the AI can do from start to finish. */
export type Area = "web" | "writing" | "translation" | "script" | "bot" | "data";

export type Kind = "fix" | "landing" | "website" | "shop" | "webapp" | Exclude<Area, "web">;

export interface KindInfo {
  kind: Kind;
  area: Area;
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
  fix: { kind: "fix", area: "web", label: "правка или доработка", usd: [40, 150], days: [1, 2], hours: [3, 8] },
  landing: { kind: "landing", area: "web", label: "лендинг", usd: [150, 400], days: [3, 5], hours: [12, 25] },
  website: { kind: "website", area: "web", label: "сайт на несколько страниц", usd: [300, 900], days: [5, 10], hours: [25, 60] },
  shop: { kind: "shop", area: "web", label: "интернет-магазин", usd: [700, 1800], days: [10, 20], hours: [50, 120] },
  webapp: { kind: "webapp", area: "web", label: "веб-приложение", usd: [900, 3000], days: [14, 30], hours: [80, 200] },
  writing: { kind: "writing", area: "writing", label: "тексты и статьи", usd: [20, 120], days: [1, 3], hours: [2, 8] },
  translation: { kind: "translation", area: "translation", label: "перевод", usd: [20, 150], days: [1, 3], hours: [2, 8] },
  script: { kind: "script", area: "script", label: "скрипт, парсер или автоматизация", usd: [50, 300], days: [1, 4], hours: [4, 15] },
  bot: { kind: "bot", area: "bot", label: "бот или ИИ-ассистент", usd: [100, 600], days: [3, 7], hours: [10, 40] },
  data: { kind: "data", area: "data", label: "таблицы и данные", usd: [30, 200], days: [1, 3], hours: [3, 10] },
};

export const AREA_LABELS: Record<Area, string> = {
  web: "сайты и веб-приложения",
  writing: "тексты",
  translation: "переводы",
  script: "парсеры и автоматизация",
  bot: "боты и ИИ",
  data: "таблицы и данные",
};

const WEB_KIND_WORDS: Record<"fix" | "landing" | "website" | "shop" | "webapp", RegExp[]> = {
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

interface AreaRules {
  /** Words in a title that show the job belongs to this area. */
  title: RegExp[];
  /** Freelancer.com skills (lower case) of this area. */
  jobs: RegExp[];
  /** Skills that on their own mean the job is in this area. */
  core: RegExp[];
}

const exact = (names: string[]) => names.map((n) => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));

const WEB_CORE = exact([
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
]);

export const AREAS: Record<Area, AreaRules> = {
  web: {
    title: [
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
    ],
    jobs: [...WEB_CORE, ...exact(["javascript", "node.js", "typescript"])],
    core: WEB_CORE,
  },
  writing: {
    title: [
      /\barticles?\b/,
      /\bblog\b/,
      /\bcopywrit(er|ers|ing)\b/,
      /\bcontent (writ(er|ers|ing)|creation)\b/,
      /\bghostwrit\w*/,
      /\bproofread\w*/,
      /\bproduct descriptions?\b/,
      /\bnewsletters?\b/,
      /\bpress releases?\b/,
      /\be-?books?\b/,
      /\bseo (articles?|content|texts?)\b/,
      /\bwriters?\b/,
      /\bwriting\b/,
    ],
    jobs: [
      ...exact([
        "article writing",
        "content writing",
        "copywriting",
        "ghostwriting",
        "blog",
        "blog writing",
        "creative writing",
        "technical writing",
        "research writing",
        "proofreading",
        "editing",
        "product descriptions",
        "seo writing",
        "report writing",
        "article rewriting",
        "ebook writing",
      ]),
    ],
    core: exact([
      "article writing",
      "content writing",
      "copywriting",
      "ghostwriting",
      "blog writing",
      "creative writing",
      "technical writing",
      "proofreading",
      "product descriptions",
      "article rewriting",
      "ebook writing",
    ]),
  },
  translation: {
    title: [/\btranslat\w*/, /\blocali[sz](e|ation)\b/],
    jobs: [/translat/, /^locali[sz]ation$/],
    core: [/translat/, /^locali[sz]ation$/],
  },
  script: {
    title: [
      /\bscrap(e|er|ers|ing)\b/,
      /\bcrawl(er|ing)?\b/,
      /\bdata (extraction|mining|scraping|collection)\b/,
      /\bpython\b/,
      /\bautomat(e|ion|ing)\b/,
      /\bselenium\b/,
      /\bpuppeteer\b/,
      /\bplaywright\b/,
      /\bscripts?\b/,
      /\bapi integration\b/,
    ],
    jobs: exact(["python", "web scraping", "data mining", "data extraction", "automation", "selenium webdriver", "selenium", "scrapy", "beautiful soup", "api", "software automation"]),
    core: exact(["python", "web scraping", "data mining", "data extraction", "automation", "scrapy", "software automation"]),
  },
  bot: {
    title: [
      /\bchat ?bots?\b/,
      /\bbots?\b/,
      /\bai (agents?|assistants?|automation|integration)\b/,
      /\b(openai|chatgpt|gpt|llm|langchain|n8n|zapier)\b/,
    ],
    jobs: exact([
      "telegram api",
      "chatbot",
      "discord",
      "openai",
      "chatgpt",
      "ai chatbot development",
      "artificial intelligence",
      "ai development",
      "ai agents",
      "langchain",
      "n8n",
      "zapier",
    ]),
    core: exact(["telegram api", "chatbot", "discord", "openai", "chatgpt", "ai chatbot development", "artificial intelligence", "ai development", "ai agents", "langchain"]),
  },
  data: {
    title: [
      /\bexcel\b/,
      /\bspreadsheets?\b/,
      /\bgoogle sheets?\b/,
      /\bdata (analysis|analyst|cleaning|cleansing|processing|visuali[sz]ation)\b/,
      /\bpower ?bi\b/,
      /\bvba\b/,
      /\bcsv\b/,
      /\bpivot tables?\b/,
    ],
    jobs: exact([
      "excel",
      "microsoft excel",
      "google sheets",
      "spreadsheets",
      "data processing",
      "data analysis",
      "data cleansing",
      "data visualization",
      "statistics",
      "power bi",
      "vba",
      "excel vba",
      "tableau",
    ]),
    core: exact(["excel", "microsoft excel", "google sheets", "spreadsheets", "data processing", "data analysis", "data cleansing", "power bi", "vba", "excel vba"]),
  },
};

/** A word that starts with this stem; \b does not work with Cyrillic letters. */
const cy = (stem: string) => new RegExp(`(?<![\\p{L}\\p{N}])${stem}`, "u");

/** Ukrainian and Russian words and skill names, as used on Freelancehunt. */
const LOCAL: Record<Area, { title: RegExp[]; jobs: RegExp[] }> = {
  web: {
    title: [cy("сайт"), cy("лендин"), cy("лендін"), cy("веб-"), cy("інтернет-магазин"), cy("интернет-магазин"), cy("верстк"), cy("фронтенд"), cy("бекенд"), cy("бэкенд")],
    jobs: [cy("веб"), /сайт/u, cy("верст"), cy("інтернет-магазин"), cy("интернет-магазин"), /^php/, /laravel/, /html/, /javascript/, /typescript/, /react/, /vue/, /node/, cy("фронтенд"), cy("бекенд"), cy("бэкенд")],
  },
  writing: {
    title: [cy("стат(ь|т|ей|ья)"), cy("текст"), cy("копирайт"), cy("копірайт"), cy("рерайт"), cy("контент"), cy("описан"), cy("опис(и|ів|у)? товар")],
    jobs: [cy("копирайт"), cy("копірайт"), cy("рерайт"), /стат(ь|т|ей|ья)/u, /текст/u, /контент/u, cy("редакт"), cy("корект"), cy("коррект"), cy("наполнен"), cy("наповнен"), cy("написан")],
  },
  translation: {
    title: [cy("перевод"), cy("переклад"), cy("перевест"), cy("перекласти"), cy("локализ"), cy("локаліз")],
    jobs: [/перевод/u, /переклад/u],
  },
  script: {
    title: [cy("парс"), cy("скрипт"), cy("автоматиз"), cy("сбор данн"), cy("збір дан"), cy("выгрузк"), cy("вивантаж")],
    jobs: [/парс/u, /скрипт/u, /автоматиз/u, /сбор и обработ/u, /збір (та|і) оброб/u],
  },
  bot: {
    title: [cy("бот"), cy("чат-бот"), cy("чатбот"), cy("ии(?![\\p{L}])"), cy("ші(?![\\p{L}])"), cy("нейросет"), cy("нейромереж"), cy("штучн"), cy("искусствен")],
    jobs: [cy("бот"), /чат-бот/u, cy("штучн"), cy("искусствен"), /нейро/u, /(^|[^a-z])ai([^a-z]|$)/, /(^|[^\p{L}])(ии|ші)([^\p{L}]|$)/u],
  },
  data: {
    title: [cy("таблиц"), cy("ексел"), cy("эксел"), cy("обработк(а|у|и)? данн"), cy("обробк(а|у|и)? дан"), cy("аналіз дан"), cy("анализ данн")],
    jobs: [/эксел|ексел/u, /таблиц/u, /обработка данных|обробка даних/u, cy("аналитик"), cy("аналітик")],
  },
};

for (const area of Object.keys(LOCAL) as Area[]) {
  AREAS[area].title.push(...LOCAL[area].title);
  AREAS[area].jobs.push(...LOCAL[area].jobs);
  AREAS[area].core.push(...LOCAL[area].jobs);
}

/** Skills of work the bot does not do, even when their names share a word with ours. */
const NOT_OURS = /продвиж|просуван|реклам|smm|маркетинг|логотип|видео|відео|фото|3d|анимац|анімац|монтаж|озвуч|seo-продвиж|video|audio|voice ?over|animation|logo|photo|illustrat|рілс|reels/u;

/** Titles about video, audio, photos or logos: the bot skips them even when "AI" is in the title. */
const OFF_TOPIC_TITLE = /(?<![\p{L}])(відео|видео|video|рілс|рилс|reels|ролик|монтаж|озвуч|логотип|logo|фото(?!граф)|photo(?!graph)|анімац|анимац|3d)/u;

const ours = (job: string, res: RegExp[]) => !NOT_OURS.test(job) && res.some((re) => re.test(job));

/** When two areas fit equally well, the earlier one wins. */
const AREA_ORDER: Area[] = ["bot", "script", "data", "translation", "writing", "web"];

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

function countJobs(jobs: string[], res: RegExp[]): number {
  return jobs.filter((j) => ours(j, res)).length;
}

function pickBest(areas: Area[], score: (a: Area) => number): Area {
  return areas.reduce((best, a) => (score(a) > score(best) ? a : best), areas[0]);
}

/**
 * Which area of work this project is in, or null when the bot should skip it.
 * A word somewhere in the text is not enough (sales and writing posts mention
 * websites too): the title must name the work, or most of the listed skills
 * must belong to the areas the bot looks for.
 */
export function matchArea(p: Project): Area | null {
  const t = projectText(p);
  if (OFF_TOPIC_TITLE.test(t.title)) return null;
  const jobHits = (a: Area) => countJobs(t.jobs, AREAS[a].jobs);
  const titled = AREA_ORDER.filter((a) => hits(AREAS[a].title, t.title) > 0 && (t.jobs.length === 0 || jobHits(a) > 0));
  if (titled.length) return pickBest(titled, jobHits);

  if (!t.jobs.length) return null;
  const relevant = t.jobs.filter((j) => AREA_ORDER.some((a) => ours(j, AREAS[a].jobs))).length;
  if (relevant / t.jobs.length < 0.5) return null;
  const withCore = AREA_ORDER.filter((a) => countJobs(t.jobs, AREAS[a].core) > 0);
  return withCore.length ? pickBest(withCore, jobHits) : null;
}

/** How strongly the project fits its area; higher is better. */
export function areaScore(p: Project, area: Area): number {
  const t = projectText(p);
  return hits(AREAS[area].title, t.title) * 3 + countJobs(t.jobs, AREAS[area].jobs) * 2;
}

/** The project's skills that belong to the area, as named on Freelancer.com. */
export function matchedSkills(p: Project, area: Area | null = matchArea(p)): string[] {
  if (!area) return [];
  return (p.jobs ?? []).map((j) => j.name).filter((n) => ours(n.toLowerCase(), AREAS[area].jobs));
}

/** Guess what kind of job this is, to price it. */
export function classify(p: Project): KindInfo {
  const area = matchArea(p) ?? "web";
  if (area !== "web") return KINDS[area];

  const t = projectText(p);
  const order = ["webapp", "shop", "website", "landing", "fix"] as const;
  let best: Kind = "website";
  let bestScore = -1;
  for (const kind of order) {
    const score = hits(WEB_KIND_WORDS[kind], t.title) * 3 + hits(WEB_KIND_WORDS[kind], t.body);
    if (score > bestScore) {
      best = kind;
      bestScore = score;
    }
  }
  // A small fix named in the title wins over the size of the site it is on.
  if (hits(WEB_KIND_WORDS.fix, t.title) > 0 && !/\b(build|create|develop|new|from scratch)\b/.test(t.title)) {
    best = "fix";
  }
  if (bestScore <= 0) best = "website";
  return KINDS[best];
}
