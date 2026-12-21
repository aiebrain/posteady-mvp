import { createHash, createHmac, timingSafeEqual } from "crypto";
import { ApiError } from "@/lib/errors";

export const CLIENT_LINK_MS = 7 * 24 * 60 * 60 * 1000;
export const AI_LINK_MS = 60 * 60 * 1000;
export const MESSAGING_WINDOW_MS = 24 * 60 * 60 * 1000;
export const COMPETITOR_REFRESH_MS = 24 * 60 * 60 * 1000;
export const API_KEY_LIMIT_PER_MINUTE = 120;
export const API_USER_LIMIT_PER_MINUTE = 240;
export const SAVED_REPLY_LIMIT = 200;
export const SLUG_PATTERN = /^[a-z0-9._-]{3,30}$/;
export const RANK_HOURS = [3, 8, 12, 16, 20] as const;
export type RankHour = (typeof RANK_HOURS)[number];

export type StageMode = "auto" | "approval" | "paused";
export type PipelineStage = "collect" | "select" | "produce" | "schedule" | "evaluate";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacSha256(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function signaturesMatch(expected: string, provided: string | null | undefined): boolean {
  if (!provided) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(provided.trim());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyWebhookSignature(secret: string, rawBody: string, signature: string | null | undefined): boolean {
  const expected = hmacSha256(secret, rawBody);
  const normalized = (signature ?? "").replace(/^sha256=/, "");
  return signaturesMatch(expected, normalized);
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

export function payloadHash(payload: unknown): string {
  return sha256(stableStringify(payload));
}

export function resolveIdempotency(
  existing: { payloadHash: string; response: unknown } | undefined,
  hash: string,
): { action: "create" } | { action: "replay"; response: unknown } | { action: "conflict" } {
  if (!existing) return { action: "create" };
  if (existing.payloadHash === hash) return { action: "replay", response: existing.response };
  return { action: "conflict" };
}

export function assertSlug(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  if (!SLUG_PATTERN.test(normalized)) {
    throw new ApiError(422, "VALIDATION_ERROR", "아이디는 3~30자의 소문자, 숫자, ., _, - 만 사용할 수 있습니다.");
  }
  return normalized;
}

export function previousWindow(fromIso: string, toIso: string): { from: number; to: number; previousFrom: number; previousTo: number } {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    throw new ApiError(422, "VALIDATION_ERROR", "비교 기간이 올바르지 않습니다.");
  }
  const span = to - from;
  return { from, to, previousFrom: from - span, previousTo: from };
}

export function inHalfOpen(stamp: string, from: number, to: number): boolean {
  const time = new Date(stamp).getTime();
  return time >= from && time < to;
}

export function compareTotals(current: number, previous: number): { current: number; previous: number; delta: number; ratio: number | null } {
  const delta = current - previous;
  const ratio = previous === 0 ? (current === 0 ? 0 : null) : delta / previous;
  return { current, previous, delta, ratio };
}

export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0] ?? {});
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => csvCell(row[header])).join(","));
  return lines.join("\n");
}

export function reactionScore(metrics: {
  shares?: number;
  saves?: number;
  reposts?: number;
  quotes?: number;
  likes?: number;
  comments?: number;
}): number {
  return (
    (metrics.shares ?? 0) * 4 +
    (metrics.saves ?? 0) * 3 +
    ((metrics.reposts ?? 0) + (metrics.quotes ?? 0)) * 2 +
    ((metrics.likes ?? 0) + (metrics.comments ?? 0))
  );
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return sorted[mid] ?? 0;
}

export function stageOutcome(mode: StageMode): "done" | "waiting_approval" | "paused" {
  if (mode === "auto") return "done";
  if (mode === "approval") return "waiting_approval";
  return "paused";
}

export function messagingWindowOpen(platform: string, lastInboundAt: string | null, now = new Date()): boolean {
  if (platform !== "instagram" && platform !== "facebook") return true;
  if (!lastInboundAt) return false;
  return now.getTime() - new Date(lastInboundAt).getTime() <= MESSAGING_WINDOW_MS;
}

export function canSeeDirectMessages(
  visibility: "workspace" | "connector_only" | "hidden",
  userId: string,
  connectedBy: string | null,
): boolean {
  if (visibility === "hidden") return false;
  if (visibility === "connector_only") return connectedBy === userId;
  return true;
}

export function keywordMatches(mode: "any" | "keywords", keywords: string[], text: string): boolean {
  if (mode === "any") return true;
  const haystack = text.toLowerCase();
  return keywords.some((keyword) => keyword.trim() && haystack.includes(keyword.trim().toLowerCase()));
}

export function approvalAfterEdit(state: string, contentChanged: boolean): string {
  if (state === "approved" && contentChanged) return "pending_approval";
  return state;
}

export function isRankHour(value: number): value is RankHour {
  return (RANK_HOURS as readonly number[]).includes(value);
}

export function applyLocalization(
  body: string,
  locale: { toneGuideline?: string; closingCta?: string; requiredPhrases?: string[] } | null | undefined,
): string {
  if (!locale) return body;
  let next = body;
  const tone = locale.toneGuideline?.trim();
  if (tone && !next.includes(tone)) next = `${next}\n말투: ${tone}`;
  for (const phrase of locale.requiredPhrases ?? []) {
    const text = phrase.trim();
    if (text && !next.includes(text)) next = `${next}\n${text}`;
  }
  const cta = locale.closingCta?.trim();
  if (cta && !next.includes(cta)) next = `${next}\n${cta}`;
  return next;
}

export function hitFixedWindow(
  buckets: { key: string; windowStart: string; count: number }[],
  key: string,
  limit: number,
  now: Date,
): { limited: boolean; count: number } {
  const windowMs = 60_000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs).toISOString();
  let bucket = buckets.find((item) => item.key === key && item.windowStart === windowStart);
  if (!bucket) {
    bucket = { key, windowStart, count: 0 };
    buckets.push(bucket);
  }
  if (bucket.count + 1 > limit) return { limited: true, count: bucket.count };
  bucket.count += 1;
  return { limited: false, count: bucket.count };
}

export function monthKey(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function queueLagMs(runAfter: string[], now: Date): number {
  const due = runAfter
    .map((stamp) => now.getTime() - new Date(stamp).getTime())
    .filter((lag) => lag > 0);
  if (due.length === 0) return 0;
  return Math.max(...due);
}

export function failureRate(published: number, failed: number): number {
  const total = published + failed;
  if (total === 0) return 0;
  return failed / total;
}

export const DEMO_BILLING_WEBHOOK_SECRET = "posteady-demo-billing-webhook";
export const DEMO_SNS_WEBHOOK_SECRET = "posteady-demo-sns-webhook";
