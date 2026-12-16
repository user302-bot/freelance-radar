import { matchedSkills } from "./classify";
import type { PriceAdvice } from "./pricing";
import type { Project } from "./types";

const PLAN: Record<string, string[]> = {
  fix: [
    "look at the current code and reproduce the problem",
    "fix it cleanly without breaking anything else",
    "test on desktop and mobile and explain what was changed",
  ],
  landing: [
    "agree on structure and copy, then a quick design draft",
    "build a fast, responsive page (Next.js or plain HTML/CSS) with smooth animations",
    "connect forms and analytics, test on all devices and deploy",
  ],
  website: [
    "agree on pages and structure, then a design draft for the main page",
    "build a fast, responsive site with clean, SEO-friendly code",
    "connect forms, test on all devices and deploy with your domain",
  ],
  shop: [
    "agree on catalog, product pages and checkout flow",
    "build the shop with cart, checkout (Stripe) and an admin panel for products and orders",
    "test the full order flow and deploy",
  ],
  webapp: [
    "clarify the main user flows and data model",
    "build the app step by step (React/Next.js, TypeScript, API and database), with a demo after each milestone",
    "add tests, deploy and hand over the code with short docs",
  ],
};

const QUESTION: Record<string, string> = {
  fix: "Could you share access to the code (or the repository) and a link where I can see the problem?",
  landing: "Do you already have a design or text for the page, or should I propose them?",
  website: "How many pages do you need, and do you have a design or a site you like as a reference?",
  shop: "Roughly how many products will you have, and which payment methods do you need?",
  webapp: "Do you have a list of the main features for the first version, or should we shape it together?",
};

const NOT_TECH = new Set([
  "website design",
  "web design",
  "web development",
  "landing pages",
  "frontend development",
  "front end development",
  "full stack development",
  "web application",
]);

function trimTitle(title: string): string {
  const t = title.trim().replace(/\s+/g, " ");
  return t.length > 80 ? `${t.slice(0, 77)}...` : t;
}

/** A short English proposal for Dima to edit and post himself. */
export function draftProposal(p: Project, price: PriceAdvice, signature: string): string {
  // Only technologies read well after "with"; job areas like "Website Design" do not.
  const skills = matchedSkills(p).filter((s) => !NOT_TECH.has(s.toLowerCase()));
  const kind = price.kind.kind;
  const stack = skills.length ? skills.slice(0, 4).join(", ") : "modern web technologies";
  const amount =
    price.type === "hourly"
      ? `${price.currencySign}${price.amount}/hour`
      : `${price.currencySign}${price.amount} ${price.currencyCode === "USD" ? "" : price.currencyCode}`.trim();
  const timing =
    price.type === "hourly"
      ? `I estimate about ${price.hours?.[0]}–${price.hours?.[1]} hours of work.`
      : `I can deliver in ${price.days} day${price.days === 1 ? "" : "s"}.`;

  const lines = [
    "Hi,",
    "",
    `I read your project "${trimTitle(p.title)}" and it is exactly the kind of work I do. I build clean, fast and responsive web projects with ${stack}, and I take care of the details: mobile layout, page speed and tidy code you can maintain later.`,
    "",
    "How I would do it:",
    ...PLAN[kind].map((s, i) => `${i + 1}. ${s[0].toUpperCase()}${s.slice(1)}.`),
    "",
    `My price is ${amount}. ${timing} You can see examples of my work in my Freelancer portfolio.`,
    "",
    QUESTION[kind],
    "",
    "Best regards,",
    signature,
  ];
  return lines.join("\n");
}
