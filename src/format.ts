import { matchedSkills } from "./classify";
import { rateOf } from "./filter";
import type { PriceAdvice } from "./pricing";
import { escapeHtml as e } from "./telegram";
import type { Owner, Project } from "./types";

/** "$350", "₴1,000", or "1,000 PLN" for currencies written as a code. */
function money(sign: string, v: number): string {
  const n = Math.round(v).toLocaleString("en-US");
  return /^[A-Z]{3} $/.test(sign) ? `${n} ${sign.trim()}` : `${sign}${n}`;
}

function ago(seconds: number, now: number): string {
  const min = Math.max(0, Math.round((now - seconds) / 60));
  if (min < 1) return "только что";
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч назад`;
  return `${Math.round(h / 24)} дн назад`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}

function shorten(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function budgetLine(p: Project): string {
  const sign = p.currency?.sign ?? "$";
  const code = p.currency?.code ?? "USD";
  const min = p.budget?.minimum ?? 0;
  const max = p.budget?.maximum ?? 0;
  const per = p.type === "hourly" ? "/час" : "";
  let range = "не указан";
  if (min && max && min === max) range = `${money(sign, max)}${per}`;
  else if (min && max) range = `${money(sign, min)}–${money(sign, max)}${per}`;
  else if (min) range = `от ${money(sign, min)}${per}`;
  else if (max) range = `до ${money(sign, max)}${per}`;
  const kind = p.type === "hourly" ? "почасовой" : "фикс. цена";
  const inUsd = code !== "USD" && max ? ` (≈ $${Math.round(max * rateOf(p))})` : "";
  const showCode = code !== "USD" && !/^[A-Z]{3} $/.test(sign);
  return `${range} ${showCode ? code : ""}${inUsd}, ${kind}`.replace(/\s+,/, ",").replace(/\s{2,}/g, " ");
}

export function priceLine(price: PriceAdvice): string {
  const amount = money(price.currencySign, price.amount);
  const usdNote = price.currencyCode === "USD" ? "" : ` (≈ $${price.amountUsd})`;
  if (price.type === "hourly") {
    return `💵 <b>Ставьте ${e(amount)}/час</b>${usdNote}, работы примерно на ${price.hours?.[0]}–${price.hours?.[1]} ч`;
  }
  const payout = price.payoutUsd === undefined ? "" : `. На руки ≈ $${price.payoutUsd} после комиссии сайта`;
  return `💵 <b>Ставьте ${e(amount)}</b>${usdNote} за ${price.days} дн${payout}`;
}

/** The Telegram message for one found project (HTML). */
export function projectMessage(p: Project, owner: Owner | undefined, price: PriceAdvice, now: number): string {
  const bids = p.bid_stats?.bid_count ?? 0;
  const avg = p.bid_stats?.bid_avg;
  const sign = p.currency?.sign ?? "$";
  const bidInfo = bids
    ? `${bids} ${plural(bids, "ставка", "ставки", "ставок")}${avg ? `, средняя ${money(sign, avg)}` : ""}`
    : "ставок пока нет";
  const chance = bids < 10 ? " 🟢 мало конкурентов" : bids > 40 ? " 🔴 много конкурентов" : "";

  const lines: string[] = [];
  lines.push(`🆕 <b>${e(shorten(p.title, 150))}</b>`);
  lines.push(`📂 ${e(price.kind.label)}`);
  lines.push(`💰 Бюджет: ${e(budgetLine(p))}`);
  lines.push(`📊 ${e(bidInfo)}${chance}`);

  const client: string[] = [];
  if (owner?.country) client.push(owner.country);
  if (owner?.rating !== undefined && (owner.reviews ?? 0) > 0) {
    client.push(`★ ${owner.rating.toFixed(1)} (${owner.reviews} отзыв.)`);
  } else if (owner) client.push("отзывов о клиенте нет");
  if (client.length) lines.push(`👤 Клиент: ${e(client.join(", "))}`);

  const skills = matchedSkills(p);
  const other = (p.jobs ?? []).map((j) => j.name).filter((n) => !skills.includes(n));
  const allSkills = [...skills, ...other].slice(0, 6);
  if (allSkills.length) lines.push(`🏷 ${e(allSkills.join(", "))}`);
  if (p.time_submitted) lines.push(`⏱ Опубликован ${ago(p.time_submitted, now)}`);

  const desc = p.description || p.preview_description;
  if (desc) lines.push("", `<i>${e(shorten(desc, 600))}</i>`);

  lines.push("", priceLine(price));
  lines.push(`Почему: ${e(price.why.join("; "))}.`);
  for (const w of price.warnings) lines.push(`⚠️ ${e(w)}`);
  return lines.join("\n");
}

/** The draft as a separate plain message, easy to copy. */
export function draftMessage(price: PriceAdvice, proposal: string, canSend = false, site = "Freelancer.com"): string {
  const head =
    price.type === "hourly"
      ? `Ставка: ${money(price.currencySign, price.amount).replace(/,/g, "")}/час`
      : `Сумма: ${money(price.currencySign, price.amount).replace(/,/g, "")}, срок: ${price.days} дн.`;
  const how = canSend
    ? `Черновик отклика. Чтобы изменить текст, ответьте на это сообщение своим текстом; первой строкой можно написать «Цена: 300» и «Срок: 5». На ${site} отклик уйдёт, только когда нажмёте «Отправить отклик».`
    : "Черновик отклика (поправьте и отправьте сами на сайте):";
  return `${head}\n${how}\n\n${proposal}`;
}
