import { afterEach, describe, expect, it } from "vitest";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { availableCredits } from "@/server/domain/credits";
import { createPosts } from "@/server/domain/posts";
import { getPublisher, publisherTrace, resetPublisherTrace } from "@/server/publish/adapters";
import { runPublisher } from "@/server/publish/worker";
import { setRepositoryForTests } from "@/server/repository";
import type { Platform } from "@/lib/platforms";
import { setupUser } from "./helpers";

afterEach(() => {
  setRepositoryForTests(null);
  resetPublisherTrace();
});

async function connect(repo: Awaited<ReturnType<typeof setupUser>>["repo"], userId: string, workspaceId: string, platform: Platform, id: string) {
  const started = await startConnect(repo, userId, workspaceId, platform);
  const result = await completeConnection(repo, {
    state: started.state,
    platform,
    profile: {
      platformAccountId: id,
      accountType: platform === "instagram" ? "business" : platform === "facebook" ? "page" : platform === "linkedin" ? "person" : "personal",
      username: id,
      displayName: id,
      channelId: platform === "youtube" ? "channel-1" : null,
      samplePostCount: 10,
    },
    tokens: { accessToken: `token-${id}` },
  });
  return result.account.id;
}

describe("publish worker", () => {
  it("publishes a due post once even if the worker runs twice or in parallel", async () => {
    const user = await setupUser();
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-1");
    const when = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const created = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "예약 글", mediaIds: [] },
      publish: { mode: "schedule", scheduledAt: when, timezone: "Asia/Seoul" },
    });
    expect(created.posts[0]?.status).toBe("scheduled");
    expect(created.posts[0]?.scheduledAt).toBe(new Date(when).toISOString());
    const later = new Date(Date.parse(when) + 1000);
    await runPublisher(user.repo, { now: later, workspaceId: user.workspace.id });
    await runPublisher(user.repo, { now: later, workspaceId: user.workspace.id });
    await Promise.all([
      runPublisher(user.repo, { now: later, workspaceId: user.workspace.id }),
      runPublisher(user.repo, { now: later, workspaceId: user.workspace.id }),
    ]);
    expect(publisherTrace().filter((call) => call.op === "publish")).toHaveLength(1);
    expect(user.repo.data.posts[0]?.status).toBe("published");
    expect(user.repo.data.posts[0]?.platformPostId).toBeTruthy();
    expect(user.repo.data.publishJobs.filter((job) => job.idempotencyKey === `${created.posts[0]!.id}:1`)).toHaveLength(1);
  });

  it("keeps async platforms pending until the next poll and does not create a second container", async () => {
    const user = await setupUser("async@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "instagram", "ig-1");
    const when = new Date(Date.now() + 3 * 60 * 1000).toISOString();
    await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "릴스 캡션", mediaIds: [] },
      publish: { mode: "schedule", scheduledAt: when, timezone: "UTC" },
    });
    resetPublisherTrace();
    const later = new Date(Date.parse(when) + 1000);
    await runPublisher(user.repo, { now: later, workspaceId: user.workspace.id });
    expect(user.repo.data.posts[0]?.status).toBe("processing");
    expect(publisherTrace().filter((call) => call.op === "publish")).toHaveLength(1);
    expect(publisherTrace().filter((call) => call.op === "poll")).toHaveLength(0);
    await runPublisher(user.repo, { now: later, workspaceId: user.workspace.id });
    expect(user.repo.data.posts[0]?.status).toBe("published");
    expect(publisherTrace().filter((call) => call.op === "publish")).toHaveLength(1);
    expect(publisherTrace().filter((call) => call.op === "poll")).toHaveLength(1);
    expect(getPublisher("instagram").mode).toBe("async");
    expect(getPublisher("x").mode).toBe("sync");
  });

  it("fails one channel without blocking the other and refunds X credits once", async () => {
    const user = await setupUser("mix@example.com");
    const threads = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-ok");
    const x = await connect(user.repo, user.user.id, user.workspace.id, "x", "x-bad");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const created = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [threads, x],
      common: { text: "공통 문장", mediaIds: [] },
      overrides: { [x]: { text: "실패 [[fail:권한 없음]]" } },
      publish: { mode: "now" },
    });
    const charges = user.repo.data.creditLedger.filter((row) => row.action === "x_post" && row.delta < 0);
    const refunds = user.repo.data.creditLedger.filter((row) => row.action === "x_post_refund");
    expect(charges).toHaveLength(1);
    expect(charges[0]?.delta).toBe(-2);
    expect(refunds).toHaveLength(1);
    expect(refunds[0]?.delta).toBe(2);
    expect(created.posts).toHaveLength(2);
    expect(created.posts.find((post) => post.socialAccountId === x)?.body).toBe("실패 [[fail:권한 없음]]");
    expect(created.posts.find((post) => post.socialAccountId === threads)?.body).toBe("공통 문장");
    const failed = user.repo.data.posts.find((post) => post.socialAccountId === x);
    const ok = user.repo.data.posts.find((post) => post.socialAccountId === threads);
    expect(failed?.status).toBe("failed");
    expect(failed?.failureMessage).toBe("권한 없음");
    expect(ok?.status).toBe("published");
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before);
    await runPublisher(user.repo, { workspaceId: user.workspace.id });
    expect(user.repo.data.creditLedger.filter((row) => row.action === "x_post_refund")).toHaveLength(1);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before);
  });

  it("does not retry an unknown result", async () => {
    const user = await setupUser("unknown@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "linkedin", "li-1");
    await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "확인 [[unknown]]", mediaIds: [] },
      publish: { mode: "now" },
    });
    resetPublisherTrace();
    await runPublisher(user.repo, { workspaceId: user.workspace.id });
    await runPublisher(user.repo, { workspaceId: user.workspace.id });
    expect(user.repo.data.posts[0]?.status).toBe("needs_check");
    expect(user.repo.data.publishJobs[0]?.status).toBe("unknown");
    expect(publisherTrace().filter((call) => call.op === "publish")).toHaveLength(0);
  });
});
