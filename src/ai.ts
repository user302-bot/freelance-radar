import type { Config } from "./config";
import type { PriceAdvice } from "./pricing";
import type { Env, Project } from "./types";

/**
 * Proposals written by a language model on Cloudflare Workers AI (free daily
 * allowance on the free plan). The model reads the project and writes a short
 * reply in a person's voice. If it fails or writes something odd, the bot
 * falls back to the template.
 */

export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

const LANG_NAME: Record<string, string> = { uk: "українською", ru: "на русском", en: "in English" };

function shorten(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function amountText(price: PriceAdvice, lang: string): string {
  if (price.currencyCode === "UAH") return `${price.amount} грн`;
  if (price.type === "hourly") return `${price.currencySign}${price.amount}/${lang === "en" ? "hour" : "год"}`;
  return `${price.currencySign}${price.amount}`;
}

export function buildPrompt(p: Project, price: PriceAdvice, lang: "uk" | "ru" | "en", signature: string): { system: string; user: string } {
  const amount = amountText(price, lang);
  const time =
    price.type === "hourly"
      ? `about ${price.hours?.[0]}–${price.hours?.[1]} hours of work`
      : `${price.days} days`;
  const system = [
    "You write short replies to freelance job posts for a freelancer named " + signature + ".",
    `Write ${LANG_NAME[lang]} only, the way a real person types a reply on a freelance site: plain, friendly, specific, no marketing tone.`,
    "Rules:",
    "- One paragraph of 3 to 5 sentences, with no blank lines and no line breaks, like a message typed in a chat. Start with a short greeting on the same line. No lists, no headings, no emoji, no bold.",
    "- Open with something specific from the post (what the client needs), not with a generic greeting line like 'I read your project carefully'.",
    "- Say in one or two sentences how you would do this exact job, using details from the post.",
    `- State the price ${amount} and the time ${time} exactly as given, once.`,
    "- Ask one short, useful question about the job.",
    "- Do not invent experience, past clients, years, reviews, a portfolio or links. Do not promise anything the post does not ask for.",
    "- No contact details, phone numbers, emails, messengers or links.",
    "- Avoid clichés: 'I am the perfect fit', 'exactly the kind of work I do', 'I will be happy to help', 'Уважно прочитав', 'це саме та робота', 'буду радий співпраці'.",
    "- No sign-off and no name at the end: the site already shows who wrote it.",
    "Return only the reply text.",
  ].join("\n");
  const user = [
    `Job title: ${p.title}`,
    `Job post: ${shorten(p.description || p.preview_description || "", 1800)}`,
    p.jobs?.length ? `Skills listed: ${p.jobs.map((j) => j.name).join(", ")}` : "",
    `Type of work: ${price.kind.label}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

/** Reject text that breaks the rules, so the template is used instead. */
export function acceptable(text: string, price: PriceAdvice): boolean {
  if (text.length < 120 || text.length > 1500) return false;
  if (/https?:|www\.|@|\+?\d[\d\s()-]{8,}\d|t\.me|telegram|viber|whatsapp|вайбер|телеграм/i.test(text)) return false;
  if (/^\s*([-*•]|\d+[.)])\s/m.test(text)) return false;
  const digits = text.replace(/(\d)[\s\u00a0,.](?=\d{3}(?!\d))/g, "$1");
  if (!digits.includes(String(price.amount))) return false;
  return true;
}

export async function aiProposal(
  env: Env,
  cfg: Config,
  p: Project,
  price: PriceAdvice,
  lang: "uk" | "ru" | "en",
  signature: string,
): Promise<string | null> {
  const ai = env.AI as AiBinding | undefined;
  if (!ai || !cfg.aiModel) return null;
  const { system, user } = buildPrompt(p, price, lang, signature);
  try {
    const out = (await ai.run(cfg.aiModel, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      max_tokens: 600,
      temperature: 0.7,
    })) as { response?: unknown };
    const text = typeof out?.response === "string" ? out.response.replace(/\*\*/g, "").replace(/\s*\n+\s*/g, " ").trim() : "";
    return acceptable(text, price) ? text : null;
  } catch {
    return null;
  }
}
