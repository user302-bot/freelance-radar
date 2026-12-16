import { describe, expect, it } from "vitest";
import { classify } from "../src/classify";
import { readConfig } from "../src/config";
import { judge } from "../src/filter";
import { budgetLine, projectMessage } from "../src/format";
import { advise, fixedFee, niceRound } from "../src/pricing";
import { draftProposal } from "../src/proposal";
import { escapeHtml } from "../src/telegram";
import { makeEnv, NOW, project } from "./helpers";

const cfg = readConfig(makeEnv());

describe("filter", () => {
  it("accepts a web development project", () => {
    expect(judge(project(), cfg).ok).toBe(true);
  });

  it("skips builders from the exclude list", () => {
    const v = judge(project({ title: "Fix my WordPress theme", jobs: [{ id: 9, name: "WordPress" }] }), cfg);
    expect(v).toEqual({ ok: false, reason: "excluded word: wordpress" });
  });

  it("skips projects that are not web development", () => {
    const v = judge(
      project({ title: "Translate a book into Spanish", description: "200 pages", preview_description: "", jobs: [{ id: 5, name: "Translation" }] }),
      cfg,
    );
    expect(v.ok).toBe(false);
  });

  it("skips tiny budgets, converting currency", () => {
    const inr = project({ currency: { code: "INR", sign: "₹", exchange_rate: 0.012 }, budget: { minimum: 600, maximum: 1500 } });
    expect(judge(inr, cfg)).toEqual({ ok: false, reason: "budget $18" });
  });

  it("skips crowded projects and posts asking to move to messengers", () => {
    expect(judge(project({ bid_stats: { bid_count: 120, bid_avg: 300 } }), cfg).ok).toBe(false);
    expect(judge(project({ description: "Landing page. Contact me on Telegram for details" }), cfg).ok).toBe(false);
  });

  it("skips projects in other languages and closed ones", () => {
    expect(judge(project({ language: "de" }), cfg).ok).toBe(false);
    expect(judge(project({ frontend_project_status: "closed" }), cfg).ok).toBe(false);
  });

  // Posts the bot let through on its first live day (Dec 16), shortened.
  it("skips writing, sales, self-promotion and products for sale", () => {
    const writers = project({
      title: "Entry level Content writers and blog writers needed",
      description: "I need entry-level content and blog writers to create Blog articles for your website focused on Business and marketing.",
      jobs: ["Copywriting", "Proofreading", "Blog", "Technical Writing", "Ghostwriting", "Article Writing"].map((name, id) => ({ id, name })),
    });
    const sales = project({
      title: "B2B International Sales Freelancers | Work From Home | Sales - Bases Earnings",
      description: "International B2B Sales Freelancer Company. Website: https://example.net/ About the Company...",
      jobs: ["Sales", "Sales Promotion", "Sales Management", "B2B Marketing", "Business Development"].map((name, id) => ({ id, name })),
    });
    const qa = project({
      title: "QA Automation for Reliable Software Delivery",
      description: "Experienced QA Automation Engineer specialising in Playwright, Selenium, TypeScript, Python. My day-to-day work involves analysing business requirements.",
      jobs: ["Typescript", "Java", "Python", "Testing / QA", "Test Automation", "Selenium"].map((name, id) => ({ id, name })),
    });
    const wallpaper = project({
      title: 'Sell Fully Functional Wallpaper App for Laptops - "LiveWall"',
      description: "We are offering LiveWall, a feature-packed wallpaper app tailored for laptops.",
      jobs: ["Website Design", "Graphic Design", "Mobile App Development", "iPhone", "Game Development"].map((name, id) => ({ id, name })),
    });
    for (const p of [writers, sales, qa, wallpaper]) expect(judge(p, cfg).ok, p.title).toBe(false);
  });

  it("still finds real web jobs", () => {
    const bakery = project({
      title: "New website for my bakery",
      description: "Five pages, menu and contact form. Mobile friendly.",
      jobs: ["Website Design", "HTML", "PHP", "Graphic Design"].map((name, id) => ({ id, name })),
    });
    const fix = project({
      title: "Fix navigation bug",
      description: "Menu does not open on iPhone.",
      jobs: ["React.js", "CSS"].map((name, id) => ({ id, name })),
    });
    const portfolio = project({
      title: "Portfolio site for a photographer",
      description: "I am a photographer and need a clean portfolio with galleries.",
      jobs: ["Website Design", "Web Development"].map((name, id) => ({ id, name })),
    });
    for (const p of [bakery, fix, portfolio]) expect(judge(p, cfg).ok, p.title).toBe(true);
  });

  it("reads custom settings", () => {
    const c = readConfig(makeEnv({ SEARCH_QUERIES: "Vue, Nuxt ", MIN_BUDGET_USD: "100", MAX_PER_RUN: "999" }));
    expect(c.queries).toEqual(["vue", "nuxt"]);
    expect(c.minBudgetUsd).toBe(100);
    expect(c.maxPerRun).toBe(20);
  });
});

describe("classify", () => {
  it("tells kinds of work apart", () => {
    expect(classify(project()).kind).toBe("landing");
    expect(classify(project({ title: "Online store with Stripe checkout", description: "e-commerce for shoes" })).kind).toBe("shop");
    expect(classify(project({ title: "Admin dashboard for our SaaS", description: "React full stack web app" })).kind).toBe("webapp");
    expect(classify(project({ title: "Fix bug in my React website header", description: "menu not working on mobile" })).kind).toBe("fix");
    expect(classify(project({ title: "Build a new website and fix SEO", description: "" })).kind).toBe("website");
  });
});

describe("pricing", () => {
  it("rounds to natural numbers", () => {
    expect(niceRound(17.4)).toBe(17);
    expect(niceRound(83)).toBe(85);
    expect(niceRound(377)).toBe(380);
    expect(niceRound(1234)).toBe(1250);
  });

  it("charges the larger of 10% and $5", () => {
    expect(fixedFee(30)).toBe(5);
    expect(fixedFee(400)).toBe(40);
  });

  it("suggests a fixed price a bit under the average bid and inside the budget", () => {
    const a = advise(project());
    // 0.7 * 420 * 0.9 + 0.3 * 275 = 347.1 -> 350
    expect(a.amount).toBe(350);
    expect(a.type).toBe("fixed");
    expect(a.payoutUsd).toBe(315);
    expect(a.days).toBeGreaterThanOrEqual(3);
    expect(a.days).toBeLessThanOrEqual(5);
    expect(a.why.join(" ")).toContain("средняя ставка $420");
  });

  it("keeps the price inside the client's budget", () => {
    const a = advise(project({ budget: { minimum: 30, maximum: 100 }, bid_stats: { bid_count: 20, bid_avg: 300 } }));
    expect(a.amount).toBe(100);
    expect(a.warnings.length).toBeGreaterThan(0);
  });

  it("uses its own range when there are few bids", () => {
    const a = advise(project({ budget: { minimum: 10, maximum: 5000 }, bid_stats: { bid_count: 0, bid_avg: null } }));
    expect(a.amount).toBe(280); // middle of the landing range
  });

  it("prices in the project's currency", () => {
    const a = advise(project({ currency: { code: "EUR", sign: "€", exchange_rate: 1.1 }, budget: { minimum: 250, maximum: 750 }, bid_stats: { bid_count: 10, bid_avg: 400 } }));
    expect(a.currencyCode).toBe("EUR");
    expect(a.amountUsd).toBe(360); // 0.7*440*0.9 + 82.5 = 359.7
    expect(a.amount).toBe(330); // 360 / 1.1 = 327 -> 330
  });

  it("suggests an hourly rate for hourly projects", () => {
    const a = advise(project({ type: "hourly", budget: { minimum: 15, maximum: 25 }, bid_stats: { bid_count: 8, bid_avg: 22 } }));
    expect(a.type).toBe("hourly");
    expect(a.amount).toBe(20); // 22 * 0.9 = 19.8
    expect(a.hours).toBeDefined();
  });
});

describe("messages", () => {
  it("escapes HTML", () => {
    expect(escapeHtml("<b>&</b>")).toBe("&lt;b&gt;&amp;&lt;/b&gt;");
  });

  it("formats the budget", () => {
    expect(budgetLine(project())).toBe("$250–$750, фикс. цена");
    expect(budgetLine(project({ type: "hourly", budget: { minimum: 15, maximum: 25 } }))).toBe("$15–$25/час, почасовой");
    expect(budgetLine(project({ currency: { code: "EUR", sign: "€", exchange_rate: 1.1 } }))).toBe("€250–€750 EUR (≈ $825), фикс. цена");
  });

  it("builds a project message with the price and the reason", () => {
    const p = project({ title: "Landing <page> & more" });
    const msg = projectMessage(p, { country: "Germany", rating: 4.9, reviews: 12 }, advise(p), NOW);
    expect(msg).toContain("Landing &lt;page&gt; &amp; more");
    expect(msg).toContain("12 ставок, средняя $420");
    expect(msg).toContain("Germany, ★ 4.9 (12 отзыв.)");
    expect(msg).toContain("Next.js, Website Design, Graphic Design");
    expect(msg).toContain("10 мин назад");
    expect(msg).toContain("<b>Ставьте $350</b>");
    expect(msg.length).toBeLessThan(4096);
  });

  it("keeps very long descriptions under Telegram's limit", () => {
    const p = project({ description: "x".repeat(10000) });
    expect(projectMessage(p, undefined, advise(p), NOW).length).toBeLessThan(4096);
  });

  it("drafts an English proposal without contact details", () => {
    const p = project();
    const text = draftProposal(p, advise(p), "Dima");
    expect(text).toContain('"Build a landing page for my SaaS in Next.js"');
    expect(text).toContain("with Next.js, and I take care");
    expect(text).toContain("My price is $350.");
    expect(text).toMatch(/Dima$/);
    expect(text).not.toMatch(/telegram|@|whatsapp|skype/i);
  });
});
