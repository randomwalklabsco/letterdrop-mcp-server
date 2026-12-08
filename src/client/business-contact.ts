/**
 * Business contact details only, in the published vocabulary.
 *
 * Every tool that returns a person runs its output through this module, so
 * the rules live in one place:
 *
 * - a person's email is published as `businessEmail`, and only when it is not
 *   on a consumer mailbox domain (consumer mailboxes are filtered out); their
 *   phone as `businessPhone`, as provided by enrichment (it may be a mobile).
 * - signal dates and summaries use the names `signals`, `signalDate`,
 *   `firstSignalDate`, `latestSignalDate` and `latestSignalSummary`.
 * - the profile link and the per-channel recommendation flags carry the
 *   network in their upstream field names. They are read by shape, so this
 *   server names no network: a profile link is published as
 *   `contact_profile_url` (a company page as `company_page_url`), and the
 *   channel flags fold onto `socialNetwork`, `email` and `call` through an
 *   allowlist.
 *
 * Pure functions only.
 */

export type Row = Record<string, any>;

// ── Business email ──────────────────────────────────────────────────────────

// Consumer mailbox domains. An address on one of these is a personal address,
// not a business one, so it is never returned as a business email.
const CONSUMER_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "rocketmail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "gmx.com",
  "gmx.net",
  "gmx.de",
  "web.de",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "mail.ru",
  "qq.com",
  "163.com",
  "126.com",
  "fastmail.com",
  "hey.com",
  "tutanota.com",
  // US and UK internet providers.
  "comcast.net",
  "att.net",
  "sbcglobal.net",
  "verizon.net",
  "btinternet.com",
  // Regional providers.
  "bk.ru",
  "inbox.ru",
  "list.ru",
  "foxmail.com",
  "yeah.net",
  "rediffmail.com",
  "naver.com",
  "hanmail.net",
  // Relay addresses: they forward to a personal mailbox.
  "duck.com",
  "privaterelay.appleid.com"
]);

// Providers with a domain per country (aol.co.uk, gmx.fr, yandex.ua, ...).
const CONSUMER_EMAIL_DOMAIN_PREFIXES = [
  "yahoo.",
  "hotmail.",
  "outlook.",
  "live.",
  "gmail.",
  "aol.",
  "gmx.",
  "yandex.",
  "protonmail.",
  "msn."
];

/** A consumer domain itself or any subdomain of one. */
const isConsumerDomain = (domain: string) => {
  const labels = domain.split(".");
  return labels.some((_label, index) =>
    CONSUMER_EMAIL_DOMAINS.has(labels.slice(index).join("."))
  );
};

// One address only: a value holding two (`a@acme.com; b@gmail.com`) or
// anything with spaces is not published.
const SINGLE_ADDRESS_PATTERN = /^[^\s,;@]+@[^\s,;@]+$/;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The address when it is on a business domain; "" for a consumer mailbox. */
export function businessEmailOf(value: unknown): string {
  const address = text(value).trim();
  if (!SINGLE_ADDRESS_PATTERN.test(address)) return "";
  const domain = address.split("@")[1].toLowerCase();
  if (isConsumerDomain(domain)) return "";
  if (
    CONSUMER_EMAIL_DOMAIN_PREFIXES.some((prefix) => domain.startsWith(prefix))
  ) {
    return "";
  }
  return address;
}

// ── Profile links, read by shape ────────────────────────────────────────────

// contact_<network>_url, company_<network>_url, profile_<network>_url. The
// middle words below are not a network: they are this module's own published
// names or other links the API carries.
const NETWORK_URL_KEY_PATTERN = /^(contact|company|profile)_([a-z]+)_url$/;
const NON_NETWORK_URL_WORDS = new Set([
  "profile",
  "page",
  "logo",
  "work",
  "phone",
  "website"
]);

/** The published name for a network-named link key, or null if it is not one. */
export function publishedUrlKeyOf(key: string): string | null {
  const match = NETWORK_URL_KEY_PATTERN.exec(key);
  if (!match || NON_NETWORK_URL_WORDS.has(match[2])) return null;
  if (match[1] === "company") return "company_page_url";
  if (match[1] === "contact") return "contact_profile_url";
  return "profile_url";
}

/** A row's profile link (contact_<network>_url), whatever the network. */
export function profileUrlOf(row: Row): string {
  const urls = Object.keys(row || {})
    .filter((key) => publishedUrlKeyOf(key) === "contact_profile_url")
    .sort()
    .map((key) => text(row[key]));
  return text(row?.contact_profile_url) || urls.find(Boolean) || "";
}

// ── Recommended channels ────────────────────────────────────────────────────

export const NEUTRAL_CHANNEL_KEYS = ["socialNetwork", "email", "call"] as const;

const CHANNEL_LABELS: Record<string, string> = {
  socialNetwork: "Social Network",
  email: "Email",
  call: "Call"
};

export type RecommendedChannels = Partial<
  Record<(typeof NEUTRAL_CHANNEL_KEYS)[number], unknown>
>;

/**
 * Fold an upstream channel map onto the published keys.
 *
 * An ALLOWLIST: `email` and `call` pass through, and every other key is treated
 * as the social channel. Matching a known key by name would be the obvious
 * alternative and it is the wrong shape: a key this server has not heard of
 * would then pass straight through to the client, which is how an upstream
 * rename becomes a published field nobody reviewed.
 */
export function normalizeRecommendedChannels(
  channels: Record<string, unknown>
): RecommendedChannels {
  const normalized: RecommendedChannels = {};
  let social: unknown;

  for (const [key, value] of Object.entries(channels || {})) {
    if (key === "email" || key === "call") {
      normalized[key] = value;
      continue;
    }
    if (key === "socialNetwork") {
      social = value;
      continue;
    }
    // An unrecognised key is the social channel under an upstream name.
    if (social === undefined || social === false) {
      social = value;
    }
  }

  if (social !== undefined) {
    normalized.socialNetwork = social;
  }
  return normalized;
}

// Upstream recommended_<channel> booleans. recommended_channels is the label.
const RECOMMENDED_FLAG_PATTERN = /^recommended_([a-z]+)$/;
const NON_CHANNEL_RECOMMENDED_KEYS = new Set(["recommended_channels"]);

/** A v2 contact row's recommended_<channel> flags, folded onto neutral keys. */
export function recommendedChannelsOf(row: Row): RecommendedChannels | null {
  const flags: Record<string, unknown> = {};
  Object.keys(row || {})
    .filter(
      (key) =>
        RECOMMENDED_FLAG_PATTERN.test(key) &&
        !NON_CHANNEL_RECOMMENDED_KEYS.has(key) &&
        typeof row[key] === "boolean"
    )
    .sort()
    .forEach((key) => {
      flags[key.slice("recommended_".length)] = row[key];
    });
  return Object.keys(flags).length ? normalizeRecommendedChannels(flags) : null;
}

/** "Social Network + Call", built from the booleans rather than parsed. */
export function channelLabelOf(channels: RecommendedChannels): string {
  return NEUTRAL_CHANNEL_KEYS.filter((key) => channels[key] === true)
    .map((key) => CHANNEL_LABELS[key])
    .join(" + ");
}

/**
 * An upstream label ("<Network> + Call") in the published vocabulary. Built
 * from the booleans when there are any; otherwise each part of the label is
 * kept only when it is Email or Call, and anything else reads as the social
 * channel. An unknown word therefore cannot reach a client intact.
 */
export function neutralChannelLabel(
  label: unknown,
  channels: RecommendedChannels | null = null
): string {
  if (channels && Object.keys(channels).length) return channelLabelOf(channels);
  const parts = text(label)
    .split(/\s*[+/&,]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return "";
  const fromLabel: RecommendedChannels = {};
  parts.forEach((part) => {
    const lower = part.toLowerCase();
    if (lower === "email") fromLabel.email = true;
    else if (lower === "call" || lower === "phone") fromLabel.call = true;
    else fromLabel.socialNetwork = true;
  });
  return channelLabelOf(fromLabel);
}

// ── Signals ─────────────────────────────────────────────────────────────────

/** A historic signal predates tracking: no signal date, only when it was recorded. */
export function isHistoricSignal(signal: Row): boolean {
  const collected =
    signal?.signal_collected_date ?? signal?.signal_recorded_date;
  return (
    signal?.signal_is_historic === true ||
    signal?.signal_freshness === "Historic" ||
    (!text(signal?.signal_date) && Boolean(text(collected)))
  );
}

/** One v2 signal in the published naming. */
export function toPublishedSignal(signal: Row): Row {
  if (!signal || typeof signal !== "object") return signal;
  const published: Row = {};
  if (signal.signal_id !== undefined) published.signal_id = signal.signal_id;
  if (signal.signal_type !== undefined)
    published.signalType = signal.signal_type;
  published.signalDate = text(signal.signal_date) || null;
  const collected = signal.signal_collected_date ?? signal.signal_recorded_date;
  if (collected !== undefined)
    published.collectedDate = text(collected) || null;
  if (signal.signal_summary !== undefined) {
    published.signalSummary = text(signal.signal_summary);
  }
  if (signal.competitor_name !== undefined) {
    published.competitorName = text(signal.competitor_name);
  }
  if (signal.competitor_rep_title !== undefined) {
    published.competitorRepTitle = text(signal.competitor_rep_title);
  }
  if (signal.signal_content_source_url !== undefined) {
    published.signalSourceUrl = text(signal.signal_content_source_url);
  }
  published.isHistoric = isHistoricSignal(signal);
  return published;
}

const RENAMED_KEYS: Record<string, string> = {
  contact_latest_signal_date: "latestSignalDate",
  contact_first_signal_date: "firstSignalDate"
};

// Keys that can only be personal details, a person's own location among them.
// Never published, whatever they hold.
const PERSONAL_KEY_PATTERN =
  /personal|home_address|date_of_birth|birth_?date|^contact_location$/i;

/**
 * A v2 column name as toPublishedRecord publishes it, or null for a column
 * that is never published.
 */
export function publishedColumnName(column: string): string | null {
  if (PERSONAL_KEY_PATTERN.test(column)) return null;
  if (column === "contact_work_email") return "businessEmail";
  if (column === "contact_phone_number") return "businessPhone";
  if (column === "recommended_channels") return "recommendedAction";
  return publishedUrlKeyOf(column) || RENAMED_KEYS[column] || column;
}

// ── Whole responses ─────────────────────────────────────────────────────────

/**
 * Any v2 payload (an account, a contact, an export preview row, a list of
 * them) with every person in it reduced to business contact details and the
 * published names. Keys this module does not recognise pass through, and
 * nested objects are converted the same way.
 */
export function toPublishedRecord<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => toPublishedRecord(item)) as T;
  }
  if (!value || typeof value !== "object") return value;

  const source = value as Row;
  const published: Row = {};
  const channels = recommendedChannelsOf(source);
  let hasLabel = false;

  for (const [key, nestedValue] of Object.entries(source)) {
    if (PERSONAL_KEY_PATTERN.test(key)) continue;
    if (key === "contact_work_email") {
      published.businessEmail = businessEmailOf(nestedValue);
      continue;
    }
    if (key === "contact_phone_number") {
      published.businessPhone = text(nestedValue);
      continue;
    }
    const urlKey = publishedUrlKeyOf(key);
    if (urlKey) {
      if (!published[urlKey]) published[urlKey] = text(nestedValue);
      continue;
    }
    if (key === "recommended_channels") {
      hasLabel = true;
      continue;
    }
    if (
      RECOMMENDED_FLAG_PATTERN.test(key) &&
      typeof nestedValue === "boolean"
    ) {
      continue;
    }
    if (key === "signals" && Array.isArray(nestedValue)) {
      published.signals = nestedValue.map(toPublishedSignal);
      continue;
    }
    if (key === "signal_freshness") continue;
    published[RENAMED_KEYS[key] || key] = toPublishedRecord(nestedValue);
  }

  if (channels) published.recommendedChannels = channels;
  if (hasLabel || channels) {
    published.recommendedAction = neutralChannelLabel(
      source.recommended_channels,
      channels
    );
  }
  if (
    Array.isArray(source.signals) &&
    published.latestSignalSummary === undefined &&
    source.signals.length
  ) {
    published.latestSignalSummary = text(source.signals[0]?.signal_summary);
  }
  return published as T;
}
