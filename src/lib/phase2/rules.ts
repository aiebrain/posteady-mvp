import { createHash } from "crypto";
import { inflateRawSync } from "zlib";
import { ApiError } from "@/lib/errors";
import type { IdeaSourceType } from "@/server/repository/types";

export const BOARD_STAGES = ["idea", "draft", "scheduled", "published"] as const;
export type BoardStage = (typeof BOARD_STAGES)[number];

export function nextBoardStage(stage: BoardStage): BoardStage | null {
  const index = BOARD_STAGES.indexOf(stage);
  return BOARD_STAGES[index + 1] ?? null;
}

export function assertAdjacentBoardMove(from: BoardStage, to: BoardStage): void {
  if (nextBoardStage(from) !== to) {
    throw new ApiError(422, "VALIDATION_ERROR", `보드는 ${labelStage(from)}에서 ${labelStage(to)}로 한 단계씩만 이동합니다.`);
  }
}

function labelStage(stage: BoardStage): string {
  return { idea: "소재", draft: "초안", scheduled: "예약", published: "게시" }[stage];
}

export const IDEA_SOURCE_TYPES: IdeaSourceType[] = [
  "rss",
  "atom",
  "youtube",
  "instagram",
  "x",
  "threads",
  "tiktok",
  "facebook_page",
  "linkedin_company",
  "reddit",
  "telegram",
  "github",
  "google_keyword",
];

export function isIdeaSourceType(value: string): value is IdeaSourceType {
  return (IDEA_SOURCE_TYPES as string[]).includes(value);
}

export function ideaSourceLimit(planCode: string): number {
  if (planCode === "creator") return 15;
  if (planCode === "pro") return 50;
  if (planCode === "factory") return 200;
  return 0;
}

export function fetchIntervalMinutes(sourceType: string): number {
  if (sourceType === "instagram" || sourceType === "tiktok" || sourceType === "reddit") return 60;
  return 30;
}

export function sourceIsDue(lastFetchedAt: string | null, sourceType: string, now = new Date()): boolean {
  if (!lastFetchedAt) return true;
  const elapsed = now.getTime() - new Date(lastFetchedAt).getTime();
  return elapsed >= fetchIntervalMinutes(sourceType) * 60 * 1000;
}

export interface FeedEntry {
  externalId: string;
  title: string;
  body: string;
  url: string;
  publishedAt: string | null;
}

export function parseFeedXml(xml: string): { title: string; items: FeedEntry[] } {
  const channel = /<channel[\s>][\s\S]*<\/channel>/i.exec(xml)?.[0] ?? xml;
  const title = decodeXml(tagText(channel, "title") || "피드");
  const blocks = [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
  const items = blocks.map((match, index) => {
    const body = match[2] ?? "";
    const linkHref = /<link\b[^>]*href=["']([^"']+)["']/i.exec(body)?.[1];
    const link = linkHref || tagText(body, "link");
    const guid = tagText(body, "guid") || tagText(body, "id") || link || `item-${index + 1}`;
    const published = tagText(body, "pubDate") || tagText(body, "published") || tagText(body, "updated");
    const summary = tagText(body, "description") || tagText(body, "summary") || tagText(body, "content");
    return {
      externalId: decodeXml(guid).slice(0, 300),
      title: decodeXml(tagText(body, "title") || "제목 없음"),
      body: decodeXml(stripTags(summary)),
      url: decodeXml(link),
      publishedAt: published ? safeDate(published) : null,
    };
  });
  return { title, items };
}

export interface OpmlOutline {
  title: string;
  url: string;
  sourceType: IdeaSourceType;
}

export function parseOpml(xml: string): OpmlOutline[] {
  const outlines = [...xml.matchAll(/<outline\b([^>]*)\/?>/gi)];
  const rows: OpmlOutline[] = [];
  for (const match of outlines) {
    const attrs = match[1] ?? "";
    const url = attr(attrs, "xmlUrl") || attr(attrs, "url");
    if (!url) continue;
    const title = attr(attrs, "title") || attr(attrs, "text") || url;
    const hinted = (attr(attrs, "sourceType") || attr(attrs, "type") || "rss").toLowerCase();
    const sourceType = isIdeaSourceType(hinted) ? hinted : hinted === "atom" ? "atom" : "rss";
    rows.push({ title, url, sourceType });
  }
  return rows;
}

export function exportOpml(sources: { title: string; url: string; sourceType: string }[]): string {
  const outlines = sources
    .map(
      (source) =>
        `    <outline text="${escapeXml(source.title)}" title="${escapeXml(source.title)}" type="${escapeXml(source.sourceType)}" xmlUrl="${escapeXml(source.url)}"/>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>포스테디 아이디어 소스</title></head>\n  <body>\n${outlines}\n  </body>\n</opml>\n`;
}

export type PhrasePlacement = "any" | "start" | "end" | "each_post" | "cover" | "closing" | "all_slides" | "caption";

export interface BrandRuleSet {
  properNouns: { from: string; to: string }[];
  forbiddenWords: string[];
  requiredPhrases: { text: string; placement: PhrasePlacement }[];
  claimPatterns: string[];
}

export const EMPTY_BRAND_RULES: BrandRuleSet = {
  properNouns: [],
  forbiddenWords: [],
  requiredPhrases: [],
  claimPatterns: [],
};

export interface TextViolation {
  kind: "forbidden" | "required" | "proper_noun" | "spelling" | "claim" | "script_mix";
  message: string;
  start: number;
  end: number;
  suggestion?: string;
}

const SPELLING: [string, string][] = [
  ["안되요", "안돼요"],
  ["갈께요", "갈게요"],
  ["됬", "됐"],
  ["되요", "돼요"],
];

const DEFAULT_CLAIMS = ["완치", "100%", "부작용이 없", "부작용 없", "즉각적인 효과", "의학적으로 입증", "보장합니다"];

const SCRIPT_PAIRS: [string, string][] = [
  ["国", "國"],
  ["东", "東"],
  ["这", "這"],
  ["对", "對"],
  ["发", "發"],
  ["后", "後"],
  ["体", "體"],
  ["万", "萬"],
];

export function mergeBrandRules(base: BrandRuleSet, override?: BrandRuleSet | null): BrandRuleSet {
  if (!override) return base;
  return {
    properNouns: override.properNouns,
    forbiddenWords: override.forbiddenWords,
    requiredPhrases: override.requiredPhrases,
    claimPatterns: override.claimPatterns,
  };
}

export function checkCopy(
  text: string,
  rules: BrandRuleSet,
  options: { spelling?: boolean; claims?: boolean; placements?: PhrasePlacement[] } = {},
): TextViolation[] {
  const issues: TextViolation[] = [];
  for (const word of rules.forbiddenWords) {
    if (!word) continue;
    let from = 0;
    while (from <= text.length) {
      const at = text.indexOf(word, from);
      if (at < 0) break;
      issues.push({
        kind: "forbidden",
        message: `금칙어 "${word}"가 있습니다.`,
        start: at,
        end: at + word.length,
        suggestion: "",
      });
      from = at + word.length;
    }
  }
  for (const noun of rules.properNouns) {
    if (!noun.from || noun.from === noun.to) continue;
    let from = 0;
    while (from <= text.length) {
      const at = text.indexOf(noun.from, from);
      if (at < 0) break;
      issues.push({
        kind: "proper_noun",
        message: `고유명사 표기 "${noun.from}"는 "${noun.to}"로 맞춥니다.`,
        start: at,
        end: at + noun.from.length,
        suggestion: noun.to,
      });
      from = at + noun.from.length;
    }
  }
  const placements = options.placements ?? ["any", "start", "end", "each_post", "caption"];
  for (const phrase of rules.requiredPhrases) {
    if (!phrase.text || !placements.includes(phrase.placement)) continue;
    const missing =
      phrase.placement === "start"
        ? !text.trimStart().startsWith(phrase.text)
        : phrase.placement === "end"
          ? !text.trimEnd().endsWith(phrase.text)
          : !text.includes(phrase.text);
    if (missing) {
      issues.push({
        kind: "required",
        message: `필수 문구 "${phrase.text}"가 빠졌습니다.`,
        start: 0,
        end: 0,
        suggestion: phrase.text,
      });
    }
  }
  if (options.spelling) {
    for (const [wrong, right] of SPELLING) {
      let from = 0;
      while (from <= text.length) {
        const at = text.indexOf(wrong, from);
        if (at < 0) break;
        issues.push({
          kind: "spelling",
          message: `"${wrong}"는 "${right}"로 고칩니다.`,
          start: at,
          end: at + wrong.length,
          suggestion: right,
        });
        from = at + wrong.length;
      }
    }
  }
  if (options.claims) {
    const patterns = [...DEFAULT_CLAIMS, ...rules.claimPatterns];
    for (const pattern of patterns) {
      if (!pattern) continue;
      const at = text.indexOf(pattern);
      if (at >= 0) {
        issues.push({
          kind: "claim",
          message: `효능·광고 표현 "${pattern}"이 기준에 걸립니다.`,
          start: at,
          end: at + pattern.length,
        });
      }
    }
  }
  const simplified = SCRIPT_PAIRS.some(([simple]) => text.includes(simple));
  const traditional = SCRIPT_PAIRS.some(([, trad]) => text.includes(trad));
  if (simplified && traditional) {
    issues.push({
      kind: "script_mix",
      message: "간체와 번체가 섞여 있습니다. 한쪽으로 맞추세요.",
      start: 0,
      end: 0,
    });
  }
  return issues;
}

export function highlightMarkup(text: string, issues: TextViolation[]): string {
  const ranges = issues
    .filter((issue) => issue.end > issue.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let cursor = 0;
  let html = "";
  for (const range of ranges) {
    if (range.start < cursor) continue;
    html += escapeXml(text.slice(cursor, range.start));
    html += `<mark data-kind="${range.kind}">${escapeXml(text.slice(range.start, range.end))}</mark>`;
    cursor = range.end;
  }
  html += escapeXml(text.slice(cursor));
  return html;
}

const DISCLOSURES = {
  coupang: {
    standard: "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.",
    ad: "[광고] 쿠팡 파트너스 활동으로 일정액의 수수료를 제공받을 수 있습니다.",
    tag: "#쿠팡파트너스 이 포스팅은 제휴 활동의 일환이며 수수료를 제공받을 수 있습니다.",
  },
  toss: "이 포스팅은 토스쇼핑 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.",
  naver: "이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.",
} as const;

export type AffiliateKind = "coupang" | "toss" | "naver";

export function detectAffiliate(text: string): AffiliateKind | null {
  if (/coupang\.com|coupa\.ng/i.test(text)) return "coupang";
  if (/toss\.im\/shopping|share\.toss|toss\.shopping|toss\.im\/share/i.test(text)) return "toss";
  if (/shopping\.naver\.com|brandconnect|shopping-connect|naver\.com\/shopping/i.test(text)) return "naver";
  return null;
}

export function ensureAffiliateDisclosure(text: string, mode: "standard" | "ad" | "tag" = "standard"): string {
  const kind = detectAffiliate(text);
  if (!kind) return text;
  const line = kind === "coupang" ? DISCLOSURES.coupang[mode] : DISCLOSURES[kind];
  if (text.includes(line)) return text;
  return `${text.trim()}\n\n${line}`;
}

export function learnRepeatedEdits(samples: { before: string; after: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const sample of samples) {
    const before = sample.before.split("\n").map((line) => line.trim()).filter(Boolean);
    const after = sample.after.split("\n").map((line) => line.trim()).filter(Boolean);
    const seen = new Set<string>();
    const limit = Math.min(before.length, after.length);
    for (let index = 0; index < limit; index += 1) {
      if (before[index] === after[index]) continue;
      const line = `${before[index]} → ${after[index]}`;
      if (seen.has(line)) continue;
      seen.add(line);
      counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([line]) => line)
    .slice(0, 6);
}

export function applyLearnedEdits(text: string, edits: string[], instructions = ""): string {
  let next = text;
  for (const edit of edits) {
    const match = /^(.*) → (.*)$/.exec(edit);
    if (!match?.[1] || match[2] == null) continue;
    if (instructions.includes(match[1])) continue;
    next = next.split(match[1]).join(match[2]);
  }
  return next;
}

export function mergeLikes(existing: string[], incoming: string[]): string[] {
  const merged: string[] = [];
  for (const line of [...existing, ...incoming]) {
    const trimmed = line.trim();
    if (!trimmed || merged.includes(trimmed)) continue;
    merged.push(trimmed);
    if (merged.length === 6) break;
  }
  return merged;
}

export interface WritingQuoteInput {
  sourceType: "link" | "text" | "file";
  channels: number;
  fileCount: number;
  languages: number;
  ocr?: boolean;
  action?: "generate" | "regenerate" | "remix" | "recycle";
}

export function quoteWriting(input: WritingQuoteInput): number {
  if (input.action === "regenerate" || input.action === "recycle") return 5;
  if (input.action === "remix") return 10;
  const channels = Math.max(1, input.channels);
  const languages = Math.max(1, input.languages);
  const extraChannels = channels - 1;
  const extraLanguages = (languages - 1) * 5;
  const ocr = input.ocr ? 5 : 0;
  if (input.sourceType === "file") {
    const files = Math.max(1, input.fileCount);
    return 15 + 10 * (files - 1) + 5 * files * extraChannels + extraLanguages + ocr;
  }
  if (input.sourceType === "text") {
    return 5 + 5 * extraChannels + extraLanguages + ocr;
  }
  return 10 + 5 * extraChannels + extraLanguages + ocr;
}

export const COMPOSER_THREAD_LIMIT = 15;
export const API_THREAD_LIMIT = 25;
export const THREAD_PLATFORMS = new Set(["threads", "x"]);
export const FIRST_COMMENT_PLATFORMS = new Set(["linkedin", "instagram", "youtube", "tiktok", "facebook"]);

export function assertThreadCount(count: number, via: "composer" | "api"): void {
  const limit = via === "api" ? API_THREAD_LIMIT : COMPOSER_THREAD_LIMIT;
  if (count < 1 || count > limit) {
    throw new ApiError(422, "VALIDATION_ERROR", `타래는 ${via === "api" ? "API 기준 25" : "작성기 기준 15"}개까지입니다. 현재 ${count}개입니다.`);
  }
}

export function threadCanResume(statuses: string[]): boolean {
  if (statuses.some((status) => status === "unknown" || status === "needs_check")) return false;
  const firstOpen = statuses.findIndex((status) => status !== "published");
  return firstOpen >= 0 && statuses[firstOpen] !== "unknown";
}

export const BULK_MAX_ROWS = 200;

export interface BulkRow {
  row: number;
  account: string;
  body: string;
  media: string;
  scheduledAt: string;
  firstComment: string;
  postType: string;
  title: string;
  visibility: string;
}

const BULK_HEADER: Record<string, keyof Omit<BulkRow, "row">> = {
  계정: "account",
  account: "account",
  본문: "body",
  body: "body",
  미디어: "media",
  media: "media",
  예약시각: "scheduledAt",
  "예약 시각": "scheduledAt",
  scheduledat: "scheduledAt",
  첫댓글: "firstComment",
  "첫 댓글": "firstComment",
  firstcomment: "firstComment",
  게시유형: "postType",
  "게시 유형": "postType",
  posttype: "postType",
  제목: "title",
  title: "title",
  공개범위: "visibility",
  "공개 범위": "visibility",
  visibility: "visibility",
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

export function mapBulkTable(table: string[][]): { rows: BulkRow[]; headerError?: string } {
  if (table.length === 0) return { rows: [], headerError: "표에 헤더가 없습니다." };
  const header = table[0] ?? [];
  const keys = header.map((name) => BULK_HEADER[name.trim().toLowerCase()] ?? BULK_HEADER[name.trim()]);
  if (!keys.includes("account") || !keys.includes("body")) {
    return { rows: [], headerError: "계정과 본문 열이 필요합니다." };
  }
  const rows = table.slice(1).map((cells, index) => {
    const record: BulkRow = {
      row: index + 2,
      account: "",
      body: "",
      media: "",
      scheduledAt: "",
      firstComment: "",
      postType: "feed",
      title: "",
      visibility: "",
    };
    keys.forEach((key, cellIndex) => {
      if (!key) return;
      record[key] = cells[cellIndex] ?? "";
    });
    if (!record.postType) record.postType = "feed";
    return record;
  });
  return { rows };
}

export function assertBulkRowCount(count: number): void {
  if (count > BULK_MAX_ROWS) {
    throw new ApiError(422, "BULK_ROW_LIMIT", `대량 예약은 한 번에 ${BULK_MAX_ROWS}줄까지입니다.`, {
      rows: count,
      limit: BULK_MAX_ROWS,
    });
  }
}

export interface OccurrenceInput {
  start: Date;
  unit: "day" | "week" | "month";
  interval: number;
  weekdays: number[];
  count?: number | null;
  until?: string | null;
}

export function buildOccurrenceDates(input: OccurrenceInput): Date[] {
  if (!Number.isInteger(input.interval) || input.interval < 1 || input.interval > 12) {
    throw new ApiError(422, "VALIDATION_ERROR", "반복 간격은 1부터 12까지입니다.");
  }
  if (input.count != null && (!Number.isInteger(input.count) || input.count < 1 || input.count > 60)) {
    throw new ApiError(422, "VALIDATION_ERROR", "반복 횟수는 1부터 60까지입니다.");
  }
  const until = input.until ? new Date(`${input.until}T23:59:59Z`) : null;
  if (input.until && Number.isNaN(until?.getTime())) {
    throw new ApiError(422, "VALIDATION_ERROR", "종료 날짜를 해석할 수 없습니다.");
  }
  const dates: Date[] = [];
  const weekdays = input.unit === "week" && input.weekdays.length > 0 ? [...input.weekdays].sort((a, b) => a - b) : null;
  let cursor = new Date(input.start);
  let guard = 0;
  while (dates.length < 61 && guard < 800) {
    guard += 1;
    if (until && cursor.getTime() > until.getTime()) break;
    if (input.count != null && dates.length >= input.count) break;
    if (weekdays) {
      const weekday = cursor.getUTCDay();
      if (weekdays.includes(weekday)) dates.push(new Date(cursor));
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
      if (weekday === 6) {
        const extra = (input.interval - 1) * 7;
        cursor = new Date(cursor.getTime() + extra * 24 * 60 * 60 * 1000);
      }
      continue;
    }
    dates.push(new Date(cursor));
    cursor = addInterval(cursor, input.unit, input.interval);
  }
  if (dates.length > 60) {
    throw new ApiError(422, "VALIDATION_ERROR", "반복 예약은 최대 60회까지 만들 수 있습니다.");
  }
  if (dates.length === 0) throw new ApiError(422, "VALIDATION_ERROR", "만들 회차가 없습니다.");
  return dates;
}

export const REMINDER_OFFSETS = ["2w", "10d", "1w", "3d", "2d", "1d", "0d"] as const;

export function reminderDates(eventAt: Date, offsets: string[] = [...REMINDER_OFFSETS]): Date[] {
  return offsets.map((offset) => {
    const days = offset.endsWith("w") ? Number(offset.slice(0, -1)) * 7 : Number(offset.slice(0, -1));
    if (!Number.isFinite(days)) throw new ApiError(422, "VALIDATION_ERROR", `알 수 없는 리마인더 간격입니다: ${offset}`);
    return new Date(eventAt.getTime() - days * 24 * 60 * 60 * 1000);
  });
}

export const CAROUSEL_RATIOS = ["1:1", "3:4", "4:5", "9:16", "16:9"] as const;
export type CarouselRatio = (typeof CAROUSEL_RATIOS)[number];

export function isCarouselRatio(value: string): value is CarouselRatio {
  return (CAROUSEL_RATIOS as readonly string[]).includes(value);
}

export const CAROUSEL_CREDIT = 20;

export function videoContentHash(payload: unknown): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

export function renderCreditCost(durationSec: number, previousHash: string | null, nextHash: string): number {
  if (previousHash && previousHash === nextHash) return 0;
  if (durationSec > 180) throw new ApiError(422, "VALIDATION_ERROR", "릴스·쇼츠는 3분까지입니다.");
  return durationSec > 90 ? 10 : 5;
}

export const LONGFORM_MAX_SECONDS = 3 * 60 * 60;
export const LONGFORM_MAX_BYTES = 10 * 1024 * 1024 * 1024;

export function assertLongformLimits(durationSec: number, bytes: number): void {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "영상 길이가 필요합니다.");
  }
  if (durationSec > LONGFORM_MAX_SECONDS) {
    throw new ApiError(422, "VALIDATION_ERROR", "롱폼 분석은 3시간까지입니다.");
  }
  if (!Number.isFinite(bytes) || bytes < 0 || bytes > LONGFORM_MAX_BYTES) {
    throw new ApiError(422, "VALIDATION_ERROR", "롱폼 파일은 10GB까지입니다.");
  }
}

export function longformAnalysisCredits(durationSec: number): number {
  return 10 + Math.ceil(durationSec / 60);
}

export function suggestClips(durationSec: number): { startSec: number; endSec: number; score: number; reason: string }[] {
  const window = Math.min(45, Math.max(20, Math.floor(durationSec / 8)));
  const count = durationSec >= 20 * 60 ? 8 : Math.min(8, Math.max(1, Math.floor(durationSec / window)));
  const clips = [];
  for (let index = 0; index < count; index += 1) {
    const start = Math.min(durationSec - window, Math.floor((durationSec / (count + 1)) * (index + 1)));
    clips.push({
      startSec: Math.max(0, start),
      endSec: Math.min(durationSec, Math.max(0, start) + window),
      score: Number((0.9 - index * 0.05).toFixed(2)),
      reason: index === 0 ? "초반 훅이 강한 구간" : "시청 지속에 유리한 구간",
    });
  }
  return clips;
}

export type ShareDestination = "draft" | "idea" | "media";

export function resolveShareTarget(input: {
  intent?: string | null;
  title?: string | null;
  text?: string | null;
  url?: string | null;
  fileName?: string | null;
}): ShareDestination {
  if (input.intent === "draft" || input.intent === "idea" || input.intent === "media") return input.intent;
  const hasText = Boolean(input.text?.trim() || input.url?.trim() || input.title?.trim());
  if (input.fileName && !hasText) return "media";
  return "idea";
}

export function emailChannel(): "log" | "smtp" {
  if (process.env.SMTP_HOST || process.env.SMTP_URL) return "smtp";
  return "log";
}

export interface ZipEntry {
  name: string;
  data: Buffer;
}

export function zipStore(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, entry.data);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + entry.data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, end]);
}

export function unzipStore(buffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature === 0x02014b50 || signature === 0x06054b50) break;
    if (signature !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const compressed = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString("utf8");
    const raw = buffer.subarray(dataStart, dataStart + compressed);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : Buffer.alloc(0);
    if (method !== 0 && method !== 8) {
      throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 압축 형식입니다. CSV로 저장해 주세요.");
    }
    entries.push({ name, data });
    offset = dataStart + compressed;
  }
  return entries;
}

export function simplePdf(pages: string[]): Buffer {
  const objects: string[] = [];
  objects.push("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n");
  const pageIds = pages.map((_, index) => 3 + index * 2);
  objects.push(`2 0 obj << /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >> endobj\n`);
  pages.forEach((page, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const stream = `BT /F1 12 Tf 48 780 Td (${escapePdf(page.slice(0, 80))}) Tj ET`;
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${3 + pages.length * 2} 0 R >> >> >> endobj\n`,
    );
    objects.push(`${contentId} 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`);
  });
  const fontId = 3 + pages.length * 2;
  objects.push(`${fontId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n`);
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += xref;
  body += `trailer << /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return Buffer.from(body);
}

export function slideSvg(title: string, body: string, ratio: string): string {
  const size = ratio === "9:16" ? [1080, 1920] : ratio === "16:9" ? [1920, 1080] : ratio === "3:4" ? [1080, 1440] : ratio === "4:5" ? [1080, 1350] : [1080, 1080];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}" viewBox="0 0 ${size[0]} ${size[1]}"><rect width="100%" height="100%" fill="#10241e"/><text x="80" y="180" fill="#f4efe4" font-size="64" font-family="sans-serif">${escapeXml(title)}</text><text x="80" y="280" fill="#d7ebe3" font-size="36" font-family="sans-serif">${escapeXml(body)}</text></svg>\n`;
}

function addInterval(date: Date, unit: "day" | "week" | "month", interval: number): Date {
  const next = new Date(date);
  if (unit === "day") next.setUTCDate(next.getUTCDate() + interval);
  else if (unit === "week") next.setUTCDate(next.getUTCDate() + 7 * interval);
  else next.setUTCMonth(next.getUTCMonth() + interval);
  return next;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

function tagText(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
  if (!match?.[1]) return "";
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(match[1]);
  return (cdata?.[1] ?? match[1]).trim();
}

function attr(source: string, name: string): string {
  const match = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(source);
  return match?.[2] ?? match?.[3] ?? "";
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapePdf(value: string): string {
  return value.replace(/[^\x20-\x7e]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function safeDate(value: string): string | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
