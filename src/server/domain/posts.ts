import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import { validatePlatformContent, xPostCreditCost, type MediaRef } from "@/lib/limits";
import type { Platform } from "@/lib/platforms";
import { transition, type PostStatus } from "@/lib/publish-state";
import type { Repository } from "@/server/repository";
import type { AppData, PostGroupRecord, PostRecord, SocialAccountRecord } from "@/server/repository/types";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge, applyRefund } from "@/server/domain/credits";
import { drainPublisher } from "@/server/publish/worker";
import { attachThread } from "@/server/domain/phase2-ops";
import { ensureApprovalRequest, noteScheduleOnlyChange } from "@/server/domain/phase3";
import { FIRST_COMMENT_PLATFORMS, THREAD_PLATFORMS } from "@/lib/phase2/rules";

function iso(date = new Date()): string {
  return date.toISOString();
}

export interface PostOverride {
  text?: string;
  mediaIds?: string[];
  title?: string;
  topicTag?: string;
  postType?: string;
  firstComment?: string;
  shareToStory?: boolean;
  visibility?: string;
}

export interface CreatePostsInput {
  workspaceId: string;
  accountIds: string[];
  common: { text: string; mediaIds: string[] };
  overrides?: Record<string, PostOverride>;
  publish: { mode: "draft" | "schedule" | "now"; scheduledAt?: string; timezone?: string };
  asTemplate?: boolean;
  threadSegments?: string[];
  via?: "composer" | "api";
  postType?: string;
}

function mediaRefs(data: AppData, workspaceId: string, ids: string[]): MediaRef[] {
  return ids.map((id) => {
    const asset = data.mediaAssets.find((item) => item.id === id && item.workspaceId === workspaceId && item.uploadStatus === "confirmed");
    if (!asset) throw new ApiError(422, "VALIDATION_ERROR", "첨부할 수 없는 미디어가 있습니다. 확인된 라이브러리 파일만 사용할 수 있습니다.");
    return { id: asset.id, mimeType: asset.mimeType, bytes: asset.bytes, durationSec: asset.durationSec };
  });
}

export function toPublicPost(post: PostRecord, segments: { postId: string; status: string }[] = []) {
  const mine = segments.filter((segment) => segment.postId === post.id);
  const canResumeThread = mine.some((segment) => segment.status === "failed") && mine.every((segment) => segment.status !== "unknown" && segment.status !== "needs_check");
  return {
    id: post.id,
    workspaceId: post.workspaceId,
    postGroupId: post.postGroupId,
    socialAccountId: post.socialAccountId,
    body: post.body,
    mediaIds: post.mediaIds,
    postType: post.postType,
    title: post.title,
    status: post.status,
    scheduledAt: post.scheduledAt,
    scheduleTimezone: post.scheduleTimezone,
    publishedAt: post.publishedAt,
    platformPostId: post.platformPostId,
    platformPostUrl: post.platformPostUrl,
    failureCode: post.failureCode,
    failureMessage: post.failureMessage,
    isTemplate: post.isTemplate,
    platformOptions: post.platformOptions,
    firstCommentStatus: post.firstCommentStatus ?? null,
    canResumeThread,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

function parseSchedule(raw: string | undefined, now: Date): string {
  if (!raw) throw new ApiError(422, "VALIDATION_ERROR", "예약 시각이 필요합니다.");
  if (!raw.endsWith("Z") && !/[+-]\d{2}:\d{2}$/.test(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "예약 시각은 타임존이 포함된 ISO 8601(UTC)이어야 합니다.");
  }
  const when = new Date(raw);
  if (Number.isNaN(when.getTime())) throw new ApiError(422, "VALIDATION_ERROR", "예약 시각을 해석할 수 없습니다.");
  const min = now.getTime() + 2 * 60 * 1000;
  const max = now.getTime() + 365 * 24 * 60 * 60 * 1000;
  if (when.getTime() < min) throw new ApiError(422, "VALIDATION_ERROR", "예약 시각은 지금부터 2분 이후여야 합니다.");
  if (when.getTime() > max) throw new ApiError(422, "VALIDATION_ERROR", "예약은 최대 1년 앞까지만 가능합니다.");
  return when.toISOString();
}

export async function createPosts(repo: Repository, userId: string, input: CreatePostsInput, now = new Date()) {
  if (!input.accountIds.length) throw new ApiError(422, "VALIDATION_ERROR", "계정을 하나 이상 선택해 주세요.");
  const uniqueAccounts = [...new Set(input.accountIds)];
  const created = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const timezone = input.publish.timezone || workspace.timezone;
    const accounts = uniqueAccounts.map((id) => {
      const account = data.socialAccounts.find((item) => item.id === id && item.workspaceId === input.workspaceId);
      if (!account) throw new ApiError(422, "VALIDATION_ERROR", "선택한 계정을 이 워크스페이스에서 찾을 수 없습니다.");
      if (account.status !== "connected" && input.publish.mode !== "draft") {
        throw new ApiError(409, "ACCOUNT_TOKEN_EXPIRED", `${account.displayName ?? account.platform} 계정을 다시 연결해 주세요.`);
      }
      return account;
    });

    const issues = accounts.flatMap((account) => {
      const override = input.overrides?.[account.id];
      const text = override?.text ?? input.common.text;
      const mediaIds = override?.mediaIds ?? input.common.mediaIds;
      const media = mediaRefs(data, input.workspaceId, mediaIds);
      const postType = override?.postType ?? input.postType;
      const found = validatePlatformContent({
        platform: account.platform,
        text,
        media,
        postType,
        title: override?.title,
        topicTag: override?.topicTag,
      }).map((issue) => ({ ...issue, accountId: account.id }));
      const threadBodies = [text, ...(input.threadSegments ?? [])].map((item) => item.trim()).filter(Boolean);
      if (threadBodies.length > 1 && !THREAD_PLATFORMS.has(account.platform)) {
        found.push({ code: "thread_platform", message: "타래는 Threads와 X에서만 쓸 수 있습니다.", accountId: account.id });
      }
      for (const segment of threadBodies.slice(1)) {
        found.push(
          ...validatePlatformContent({ platform: account.platform, text: segment, media: [], postType }).map((issue) => ({
            ...issue,
            accountId: account.id,
          })),
        );
      }
      if (postType === "document" && account.platform === "linkedin" && !media.some((item) => item.mimeType === "application/pdf")) {
        found.push({ code: "linkedin_document", message: "LinkedIn 문서 게시에는 PDF가 필요합니다.", accountId: account.id });
      }
      return found;
    });
    if (issues.length > 0 && input.publish.mode !== "draft") {
      throw new ApiError(422, "VALIDATION_ERROR", issues[0]?.message ?? "플랫폼 한도를 초과했습니다.", { issues });
    }

    let scheduledAt: string | null = null;
    if (input.publish.mode === "schedule" && !input.asTemplate) {
      scheduledAt = parseSchedule(input.publish.scheduledAt, now);
    }

    const group: PostGroupRecord = {
      id: uid(),
      workspaceId: input.workspaceId,
      authorId: userId,
      commonContent: { text: input.common.text, mediaIds: input.common.mediaIds },
      createdFrom: "composer",
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    data.postGroups.push(group);

    const posts = accounts.map((account) => buildPost(data, {
      account,
      group,
      userId,
      input,
      timezone,
      scheduledAt,
      now,
    }));
    return { posts: posts.map((post) => toPublicPost(post, data.postSegments)) };
  });

  const creditsCharged = await repo.transaction((data) =>
    data.creditLedger
      .filter((row) => created.posts.some((post) => row.refId === post.id && row.status === "charged" && row.delta < 0))
      .reduce((sum, row) => sum + Math.abs(row.delta), 0),
  );

  if (input.publish.mode === "now" && !input.asTemplate) {
    await drainPublisher(repo, { now, workspaceId: input.workspaceId, actorUserId: userId }, 3);
  }

  const posts = await repo.transaction((data) =>
    data.posts.filter((post) => created.posts.some((item) => item.id === post.id)).map((post) => toPublicPost(post, data.postSegments)),
  );
  const asyncPending = posts.some((post) => post.status === "processing" || post.status === "queued");
  return { posts, creditsCharged, accepted: asyncPending };
}

function buildPost(
  data: AppData,
  args: {
    account: SocialAccountRecord;
    group: PostGroupRecord;
    userId: string;
    input: CreatePostsInput;
    timezone: string;
    scheduledAt: string | null;
    now: Date;
  },
): PostRecord {
  const override = args.input.overrides?.[args.account.id];
  const text = override?.text ?? args.input.common.text;
  const mediaIds = override?.mediaIds ?? args.input.common.mediaIds;
  let status: PostStatus = "draft";
  if (!args.input.asTemplate && args.input.publish.mode === "schedule") status = transition("draft", "schedule");
  if (!args.input.asTemplate && args.input.publish.mode === "now") status = transition("draft", "publish_now");

  const post: PostRecord = {
    id: uid(),
    workspaceId: args.input.workspaceId,
    postGroupId: args.group.id,
    socialAccountId: args.account.id,
    authorId: args.userId,
    body: text,
    mediaIds,
    postType: override?.postType ?? args.input.postType ?? "feed",
    platformOptions: {
      ...(override?.topicTag ? { topicTag: override.topicTag } : {}),
      ...(override?.shareToStory ? { shareToStory: true } : {}),
      ...(override?.visibility ? { visibility: override.visibility } : {}),
    },
    title: override?.title ?? null,
    firstComment: override?.firstComment ?? null,
    status,
    scheduledAt: args.scheduledAt,
    scheduleTimezone: args.timezone,
    publishedAt: null,
    platformPostId: null,
    platformPostUrl: null,
    failureCode: null,
    failureMessage: null,
    isTemplate: Boolean(args.input.asTemplate),
    attempt: 1,
    creditLedgerIds: [],
    version: 1,
    createdAt: iso(args.now),
    updatedAt: iso(args.now),
  };

  if (!args.input.asTemplate && args.input.publish.mode !== "draft" && args.account.platform === "x") {
    const organizationId = data.workspaces.find((item) => item.id === args.input.workspaceId)?.organizationId;
    if (!organizationId) throw new ApiError(500, "INTERNAL", "조직을 찾을 수 없습니다.");
    const cost = xPostCreditCost(text);
    const rows = applyCharge(data, {
      organizationId,
      workspaceId: args.input.workspaceId,
      userId: args.userId,
      action: cost === 20 ? "x_post_link" : "x_post",
      cost,
      refType: "post",
      refId: post.id,
      now: args.now,
    });
    post.creditLedgerIds = rows.map((row) => row.id);
  }

  if (status === "queued") {
    const key = `${post.id}:${post.attempt}`;
    data.publishJobs.push({
      id: uid(),
      postId: post.id,
      attempt: post.attempt,
      status: "queued",
      runAfter: iso(args.now),
      lockedAt: null,
      lockedBy: null,
      platformContainerId: null,
      lastError: null,
      idempotencyKey: key,
      createdAt: iso(args.now),
      updatedAt: iso(args.now),
    });
  }

  if (post.firstComment && FIRST_COMMENT_PLATFORMS.has(args.account.platform)) {
    post.firstCommentStatus = "planned";
  }
  data.posts.push(post);
  if (!args.input.asTemplate && args.input.publish.mode !== "draft") ensureApprovalRequest(data, post, args.userId, args.now);
  const threadBodies = [text, ...(args.input.threadSegments ?? [])].map((item) => item.trim()).filter(Boolean);
  if (threadBodies.length > 1 && THREAD_PLATFORMS.has(args.account.platform)) {
    attachThread(data, post, threadBodies, args.input.via ?? "composer");
  }
  return post;
}

export async function listPosts(
  repo: Repository,
  userId: string,
  query: { workspaceId: string; status?: string; from?: string; to?: string; templates?: boolean },
) {
  return repo.transaction((data) => {
    requireMembership(data, userId, query.workspaceId);
    return data.posts
      .filter((post) => post.workspaceId === query.workspaceId)
      .filter((post) => (query.templates ? post.isTemplate : query.status === "template" ? post.isTemplate : true))
      .filter((post) => {
        if (!query.status || query.status === "all" || query.status === "template") return true;
        if (query.status === "draft") return post.status === "draft" && !post.isTemplate;
        return post.status === query.status;
      })
      .filter((post) => {
        if (!query.from && !query.to) return true;
        const stamp = post.scheduledAt ?? post.publishedAt ?? post.createdAt;
        if (query.from && stamp < query.from) return false;
        if (query.to && stamp > query.to) return false;
        return true;
      })
      .sort((a, b) => (a.scheduledAt ?? a.createdAt).localeCompare(b.scheduledAt ?? b.createdAt))
      .map((post) => toPublicPost(post, data.postSegments));
  });
}

export async function reschedulePost(repo: Repository, userId: string, postId: string, scheduledAt: string, now = new Date()) {
  const when = parseSchedule(scheduledAt, now);
  return repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    if (post.status === "published" || post.status === "sent_to_inbox" || post.status === "canceled") {
      throw new ApiError(409, "POST_NOT_CANCELLABLE", "이 게시물의 예약 시각은 바꿀 수 없습니다.");
    }
    if (post.status === "failed" || post.status === "needs_check") {
      post.status = transition(post.status, "reschedule");
      post.attempt += 1;
      post.failureCode = null;
      post.failureMessage = null;
    } else if (post.status !== "scheduled" && post.status !== "draft") {
      throw new ApiError(409, "POST_NOT_CANCELLABLE", "현재 상태에서는 시간을 바꿀 수 없습니다.");
    } else if (post.status === "draft") {
      post.status = transition(post.status, "schedule");
    }
    post.scheduledAt = when;
    post.updatedAt = iso(now);
    noteScheduleOnlyChange(data, post);
    return toPublicPost(post);
  });
}

export async function cancelPost(repo: Repository, userId: string, postId: string) {
  return repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    if (post.status !== "scheduled" && post.status !== "draft" && post.status !== "queued") {
      throw new ApiError(409, "POST_NOT_CANCELLABLE", "이미 진행된 게시물은 취소할 수 없습니다.");
    }
    if (post.status === "scheduled" || post.status === "queued") {
      post.status = transition(post.status, "cancel");
    } else {
      post.status = "canceled";
    }
    for (const job of data.publishJobs) {
      if (job.postId === post.id && (job.status === "queued" || job.status === "scheduled")) job.status = "canceled";
    }
    if (post.creditLedgerIds.length > 0) applyRefund(data, post.creditLedgerIds);
    post.updatedAt = iso();
    return toPublicPost(post);
  });
}

export async function confirmPublished(repo: Repository, userId: string, postId: string, published: boolean) {
  return repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    if (post.status !== "needs_check") {
      throw new ApiError(409, "CONFLICT", "확인이 필요한 게시물만 처리할 수 있습니다.");
    }
    if (published) {
      post.status = transition(post.status, "confirm_published");
      post.publishedAt = iso();
      post.failureCode = null;
      post.failureMessage = null;
    } else {
      if (post.creditLedgerIds.length > 0) applyRefund(data, post.creditLedgerIds);
      post.status = transition(post.status, "reschedule");
      post.attempt += 1;
      post.failureCode = null;
      post.failureMessage = null;
      post.scheduledAt = null;
      post.status = "failed";
    }
    post.updatedAt = iso();
    return toPublicPost(post);
  });
}

export function validateComposerPreview(input: {
  platform: Platform;
  text: string;
  media: MediaRef[];
  postType?: string;
  title?: string;
  topicTag?: string;
}) {
  return validatePlatformContent(input);
}
