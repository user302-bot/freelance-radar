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
  writing: [
    "agree on topic, audience, tone, length and keywords",
    "research the topic and write the first text for your review",
    "make your edits and deliver the rest on schedule, checked for grammar and originality",
  ],
  translation: [
    "check the source files and agree on terminology and format",
    "translate the meaning and tone, not word for word",
    "proofread the result and deliver it in the same format as the original",
  ],
  script: [
    "clarify the source, the data you need and the output format",
    "write the script and test it on real data",
    "deliver the code and the results with short instructions to run it again",
  ],
  bot: [
    "agree on the main commands and conversation flow",
    "build the bot and connect the services or AI model it needs",
    "test it with you, deploy it to run 24/7 and hand over access and short docs",
  ],
  data: [
    "look at your data and agree on the result you need",
    "clean and process the data, add formulas, reports or charts",
    "check the numbers and deliver the file with a short explanation",
  ],
};

const QUESTION: Record<string, string> = {
  fix: "Could you share access to the code (or the repository) and a link where I can see the problem?",
  landing: "Do you already have a design or text for the page, or should I propose them?",
  website: "How many pages do you need, and do you have a design or a site you like as a reference?",
  shop: "Roughly how many products will you have, and which payment methods do you need?",
  webapp: "Do you have a list of the main features for the first version, or should we shape it together?",
  writing: "What is the topic and the audience, and do you have examples of texts you like?",
  translation: "Which languages and roughly how many words, and is there a glossary or style guide I should follow?",
  script: "Which site or source should the data come from, and in what format do you need the results (CSV, Excel, Google Sheets)?",
  bot: "Which platform should the bot run on, and what are the main things it should do?",
  data: "Could you share a sample of the data and an example of the result you expect?",
};

/** What Dima does, by area; {stack} is replaced with the project's technologies. */
const INTRO: Record<string, string> = {
  web: "I build clean, fast and responsive web projects with {stack}, and I take care of the details: mobile layout, page speed and tidy code you can maintain later.",
  writing: "I write clear, well-researched texts in natural English that fit your audience and goals, and I always deliver on time.",
  translation: "I translate accurately and naturally, keeping the meaning, tone and terminology of the original.",
  script: "I write reliable scripts for scraping, data extraction and automation with {stack}, with clean code and clear instructions to run them.",
  bot: "I build bots and AI assistants that are stable, easy to manage and connected to the services you already use.",
  data: "I work with spreadsheets and data every day: cleaning, formulas, reports and clear charts.",
};

const DEFAULT_STACK: Record<string, string> = { web: "modern web technologies", script: "Python" };

const NOT_TECH = new Set([
  "website design",
  "web design",
  "web development",
  "landing pages",
  "frontend development",
  "front end development",
  "full stack development",
  "web application",
  "automation",
  "software automation",
  "web scraping",
  "data mining",
  "data extraction",
  "api",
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
  const area = price.kind.area;
  const stack = skills.length ? skills.slice(0, 4).join(", ") : (DEFAULT_STACK[area] ?? "");
  const intro = INTRO[area].replace("{stack}", stack);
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
    `I read your project "${trimTitle(p.title)}" and it is exactly the kind of work I do. ${intro}`,
    "",
    "How I would do it:",
    ...PLAN[kind].map((s, i) => `${i + 1}. ${s[0].toUpperCase()}${s.slice(1)}.`),
    "",
    `My price is ${amount}. ${timing}${area === "web" ? " You can see examples of my work in my Freelancer portfolio." : ""}`,
    "",
    QUESTION[kind],
    "",
    "Best regards,",
    signature,
  ];
  return lines.join("\n");
}
