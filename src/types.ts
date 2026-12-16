/** Bindings and settings the Worker receives from Cloudflare. */
export interface Env {
  STATE: KVNamespace;
  /** Secret: token from @BotFather. */
  TELEGRAM_BOT_TOKEN?: string;
  /** Secret, optional: Freelancer.com access token. Needed to send proposals with the button. */
  FREELANCER_TOKEN?: string;
  /** Comma separated search phrases. */
  SEARCH_QUERIES?: string;
  /** Comma separated words; a project that mentions one of them is skipped. */
  EXCLUDE_WORDS?: string;
  /** Skip fixed-price projects whose top budget is below this many US dollars. */
  MIN_BUDGET_USD?: string;
  /** Skip hourly projects whose top rate is below this many US dollars an hour. */
  MIN_HOURLY_USD?: string;
  /** Skip projects that already have more bids than this. */
  MAX_BIDS?: string;
  /** Most projects sent in one check. */
  MAX_PER_RUN?: string;
  /** Name used to sign proposal drafts. */
  SIGNATURE?: string;
  /** Telegram Bot API address; only changed for local tests. */
  TELEGRAM_API_BASE?: string;
  /** Freelancer.com address, changeable for the sandbox. */
  FREELANCER_API_BASE?: string;
}

export interface Currency {
  code: string;
  sign: string;
  /** How many US dollars one unit of this currency is worth. */
  exchange_rate: number;
}

/** The fields of a Freelancer.com project that the bot uses. */
export interface Project {
  id: number;
  title: string;
  seo_url?: string;
  preview_description?: string;
  description?: string;
  type: "fixed" | "hourly";
  currency?: Currency;
  budget?: { minimum?: number | null; maximum?: number | null };
  bid_stats?: { bid_count?: number; bid_avg?: number | null };
  time_submitted?: number;
  jobs?: { id: number; name: string }[];
  owner_id?: number;
  language?: string;
  frontend_project_status?: string;
  upgrades?: Record<string, boolean | null | undefined>;
  hourly_project_info?: { commitment?: { hours?: number; interval?: string } | null } | null;
}

export interface Owner {
  country?: string;
  rating?: number;
  reviews?: number;
}

export interface State {
  chatId?: number;
  paused?: boolean;
  /** Ids of projects already sent, newest last. */
  seen: number[];
  lastRunAt?: number;
  lastSentCount?: number;
  lastError?: string;
  totalSent?: number;
  /** Your Freelancer.com user id, read once with the token. */
  bidderId?: number;
}

/** A proposal waiting for the Send button. */
export interface Draft {
  text: string;
  amount: number;
  days: number;
  type: "fixed" | "hourly";
  sign: string;
}
