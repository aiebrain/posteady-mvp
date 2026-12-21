import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import { transition } from "@/lib/publish-state";
import type { Repository } from "@/server/repository";
import type { AppData, PostRecord, PublishJobRecord } from "@/server/repository/types";
import { applyRefund } from "@/server/domain/credits";
import { getPublisher, PlatformPublishError, type PublishResult } from "@/server/publish/adapters";

function iso(date = new Date()): string {
  return date.toISOString();
}

export interface PublishRunOptions {
  now?: Date;
  workspaceId?: string;
  workerId?: string;
}

function inScope(post: PostRecord, workspaceId?: string): boolean {
  return !workspaceId || post.workspaceId === workspaceId;
}

export async function runPublisher(repo: Repository, options: PublishRunOptions = {}): Promise<{ processed: string[] }> {
  const now = options.now ?? new Date();
  const workerId = options.workerId ?? `worker-${process.pid}`;
  const processed: string[] = [];

  await repo.transaction((data) => {
    for (const post of data.posts) {
      if (!inScope(post, options.workspaceId)) continue;
      if (post.status !== "scheduled" || !post.scheduledAt) continue;
      if (new Date(post.scheduledAt).getTime() > now.getTime()) continue;
      const key = `${post.id}:${post.attempt}`;
      if (data.publishJobs.some((job) => job.idempotencyKey === key)) continue;
      post.status = transition(post.status, "due");
      post.updatedAt = iso(now);
      data.publishJobs.push(newJob(post, key, now));
    }
  });

  const jobIds = await repo.transaction((data) =>
    data.publishJobs
      .filter((job) => {
        const post = data.posts.find((item) => item.id === job.postId);
        if (!post || !inScope(post, options.workspaceId)) return false;
        if (job.status === "unknown" || job.status === "failed" || job.status === "published" || job.status === "canceled") {
          return false;
        }
        return job.status === "queued" || (job.status === "processing" && Boolean(job.platformContainerId));
      })
      .map((job) => job.id),
  );

  for (const jobId of jobIds) {
    const id = await processJob(repo, jobId, workerId, now);
    if (id) processed.push(id);
  }
  return { processed };
}

function newJob(post: PostRecord, key: string, now: Date): PublishJobRecord {
  return {
    id: uid(),
    postId: post.id,
    attempt: post.attempt,
    status: "queued",
    runAfter: iso(now),
    lockedAt: null,
    lockedBy: null,
    platformContainerId: null,
    lastError: null,
    idempotencyKey: key,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
}

async function processJob(repo: Repository, jobId: string, workerId: string, now: Date): Promise<string | null> {
  return repo.transaction(async (data) => {
    const job = data.publishJobs.find((item) => item.id === jobId);
    const post = job ? data.posts.find((item) => item.id === job.postId) : undefined;
    if (!job || !post) return null;
    if (job.status === "published" || job.status === "failed" || job.status === "unknown" || job.status === "canceled") {
      return null;
    }
    if (post.status === "published" || post.status === "sent_to_inbox" || post.status === "canceled") {
      job.status = post.status === "sent_to_inbox" ? "sent_to_inbox" : post.status === "canceled" ? "canceled" : "published";
      job.updatedAt = iso(now);
      return null;
    }
    const account = data.socialAccounts.find((item) => item.id === post.socialAccountId);
    if (!account || account.status !== "connected") {
      failPost(data, post, job, "ACCOUNT_TOKEN_EXPIRED", "계정을 다시 연결해야 발행할 수 있습니다.", now);
      return post.id;
    }

    const publisher = getPublisher(account.platform);
    try {
      if (job.platformContainerId && publisher.poll) {
        const polled = await publisher.poll({ post, account, containerId: job.platformContainerId });
        applyResult(post, job, polled, now);
        return post.id;
      }
      if (job.status === "processing" && job.platformContainerId) return null;
      if (post.platformPostId) return null;

      if (post.status === "queued") {
        post.status = transition(post.status, "start");
        job.status = "processing";
        job.lockedAt = iso(now);
        job.lockedBy = workerId;
        job.updatedAt = iso(now);
        post.updatedAt = iso(now);
      }

      const result = await publisher.publish({ post, account });
      if (result.status === "pending") {
        job.platformContainerId = result.containerId ?? `cnt_${post.id.slice(0, 8)}`;
        job.status = "processing";
        post.status = "processing";
        job.updatedAt = iso(now);
        post.updatedAt = iso(now);
        return post.id;
      }
      applyResult(post, job, result, now);
      return post.id;
    } catch (error) {
      const unknown = error instanceof PlatformPublishError && error.code === "UNKNOWN";
      const message = error instanceof Error ? error.message : "발행에 실패했습니다.";
      if (unknown) {
        markUnknown(post, job, message, now);
      } else {
        failPost(data, post, job, "PUBLISH_FAILED", message, now);
      }
      return post.id;
    }
  });
}

function applyResult(post: PostRecord, job: PublishJobRecord, result: PublishResult, now: Date) {
  if (result.status === "published") {
    post.status = transition(post.status === "processing" ? "processing" : "processing", "success");
    post.publishedAt = iso(now);
    post.platformPostId = result.platformPostId ?? post.platformPostId;
    post.platformPostUrl = result.url ?? null;
    post.failureCode = null;
    post.failureMessage = null;
    job.status = "published";
  } else if (result.status === "sent_to_inbox") {
    post.status = transition("processing", "inbox");
    post.platformPostId = result.platformPostId ?? null;
    post.failureCode = null;
    post.failureMessage = null;
    job.status = "sent_to_inbox";
  } else if (result.status === "unknown") {
    markUnknown(post, job, "게시됐는지 확인할 수 없습니다.", now);
    return;
  }
  job.updatedAt = iso(now);
  post.updatedAt = iso(now);
}

function markUnknown(post: PostRecord, job: PublishJobRecord, message: string, now: Date) {
  if (post.status === "queued") post.status = transition(post.status, "start");
  if (post.status === "processing") post.status = transition(post.status, "unclear");
  if (post.status === "unknown") post.status = transition(post.status, "mark_check");
  post.failureCode = "UNKNOWN";
  post.failureMessage = message || "게시됐는지 확인이 필요합니다.";
  job.status = "unknown";
  job.lastError = { code: "UNKNOWN", message: post.failureMessage };
  job.updatedAt = iso(now);
  post.updatedAt = iso(now);
}

function failPost(data: AppData, post: PostRecord, job: PublishJobRecord, code: string, message: string, now: Date) {
  if (post.status === "queued") post.status = transition(post.status, "start");
  if (post.status === "processing") post.status = transition(post.status, "fail");
  else if (post.status === "scheduled") {
    post.status = transition(post.status, "due");
    post.status = transition(post.status, "start");
    post.status = transition(post.status, "fail");
  }
  post.failureCode = code;
  post.failureMessage = message;
  post.updatedAt = iso(now);
  job.status = "failed";
  job.lastError = { code, message };
  job.updatedAt = iso(now);
  if (post.creditLedgerIds.length > 0) {
    applyRefund(data, post.creditLedgerIds, now);
  }
}

export async function drainPublisher(repo: Repository, options: PublishRunOptions = {}, passes = 2) {
  const processed: string[] = [];
  for (let pass = 0; pass < passes; pass += 1) {
    const result = await runPublisher(repo, options);
    processed.push(...result.processed);
  }
  return { processed };
}

export function assertConnectedAccount(status: string) {
  if (status !== "connected") {
    throw new ApiError(409, "ACCOUNT_TOKEN_EXPIRED", "재연동이 필요한 계정입니다.");
  }
}
