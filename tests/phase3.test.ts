import { createHmac, randomBytes } from "crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/errors";
import { previousWindow, compareTotals, sha256 } from "@/lib/phase3/rules";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { createCarousel, exportCarousel } from "@/server/domain/phase2-ops";
import { generateExtendedDraft } from "@/server/domain/phase2-content";
import { createPosts, reschedulePost } from "@/server/domain/posts";
import {
  analyticsOverview,
  cancelSubscription,
  collectAnalytics,
  createAutomation,
  createConnectLink,
  createLinkPage,
  createPipeline,
  createRankTarget,
  decideApproval,
  dispatchPlanNotification,
  exportPostMetrics,
  exportRanks,
  getBilling,
  handleBillingWebhook,
  handleMcp,
  issueApiKey,
  linkStats,
  listApprovals,
  listConnectLinks,
  listConversations,
  listMembers,
  putApprovalPolicy,
  recordLinkEvent,
  redeemConnectLink,
  refreshCompetitor,
  refreshInbox,
  requestUgcPermission,
  revokeConnectLink,
  runAutomation,
  runIdempotentJob,
  runMonthlyReports,
  runPipeline,
  runRankChecks,
  saveLocalizationSetting,
  saveNotificationPreferences,
  scanOpsAlerts,
  scheduleDowngrade,
  sendDirectMessage,
  trackCompetitor,
  updateTrackedPostContent,
  createClientReport,
  applyRenewal,
} from "@/server/domain/phase3";
import { runPublisher } from "@/server/publish/worker";
import { setRepositoryForTests } from "@/server/repository";
import type { Platform } from "@/lib/platforms";
import { setupUser } from "./helpers";

const billingWebhookSecret = randomBytes(32).toString("base64url");

beforeAll(() => {
  process.env.BILLING_WEBHOOK_SECRET = billingWebhookSecret;
  process.env.SNS_WEBHOOK_SECRET = randomBytes(32).toString("base64url");
});

afterEach(() => {
  setRepositoryForTests(null);
});

afterAll(() => {
  delete process.env.BILLING_WEBHOOK_SECRET;
  delete process.env.SNS_WEBHOOK_SECRET;
});

function sign(body: string, secret = billingWebhookSecret) {
  return createHmac("sha256", secret).update(body).digest("hex");
}

async function connect(repo: Awaited<ReturnType<typeof setupUser>>["repo"], userId: string, workspaceId: string, platform: Platform, id: string) {
  const started = await startConnect(repo, userId, workspaceId, platform);
  const result = await completeConnection(repo, {
    state: started.state,
    platform,
    profile: {
      platformAccountId: id,
      accountType: platform === "instagram" ? "business" : platform === "facebook" ? "page" : "personal",
      username: id,
      displayName: id,
      channelId: null,
      samplePostCount: 8,
    },
    tokens: { accessToken: `token-${id}` },
  });
  return result.account.id;
}

describe("phase 3 billing, quotas, and team", () => {
  it("verifies billing signatures, ignores duplicate webhooks, and keeps a 7 day trial", async () => {
    const user = await setupUser("bill@example.com");
    const subscription = user.repo.data.subscriptions[0]!;
    expect(new Date(subscription.trialEndsAt!).getTime() - new Date(subscription.createdAt).getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    const body = JSON.stringify({
      id: "evt_1",
      type: "checkout.completed",
      provider: "mock",
      organizationId: user.organization.id,
      planCode: "pro",
      billingCycle: "monthly",
    });
    await expect(handleBillingWebhook(user.repo, body, "bad")).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });
    const first = await handleBillingWebhook(user.repo, body, sign(body));
    expect(first).toEqual({ duplicate: false, applied: true });
    expect(user.repo.data.subscriptions[0]?.planCode).toBe("pro");
    expect(user.repo.data.subscriptions[0]?.status).toBe("active");
    const periodEnd = user.repo.data.subscriptions[0]?.currentPeriodEnd;
    const second = await handleBillingWebhook(user.repo, body, sign(body));
    expect(second.duplicate).toBe(true);
    expect(user.repo.data.subscriptions[0]?.currentPeriodEnd).toBe(periodEnd);
    expect(user.repo.data.billingEvents).toHaveLength(1);
  });

  it("cancels at period end and applies a downgrade on renewal", async () => {
    const user = await setupUser("down@example.com");
    const now = new Date("2026-06-01T00:00:00.000Z");
    user.repo.data.subscriptions[0]!.status = "active";
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.currentPeriodEnd = "2026-07-01T00:00:00.000Z";
    const canceled = await cancelSubscription(user.repo, user.user.id, user.workspace.id, now);
    expect(canceled.status).toBe("canceled");
    expect(canceled.currentPeriodEnd).toBe("2026-07-01T00:00:00.000Z");
    const billing = await getBilling(user.repo, user.user.id, user.workspace.id, now);
    expect(billing.plan).toBe("pro");
    user.repo.data.subscriptions[0]!.status = "active";
    await scheduleDowngrade(user.repo, user.user.id, { workspaceId: user.workspace.id, planCode: "creator" }, now);
    applyRenewal(user.repo.data, user.organization.id, new Date("2026-07-02T00:00:00.000Z"));
    expect(user.repo.data.subscriptions[0]?.planCode).toBe("creator");
    expect(user.repo.data.subscriptions[0]?.pendingDowngrade).toBeNull();
  });

  it("returns PLAN_REQUIRED when a feature or quota is exceeded", async () => {
    const user = await setupUser("quota@example.com");
    user.repo.data.subscriptions[0]!.planCode = "scheduler";
    user.repo.data.subscriptions[0]!.status = "active";
    await expect(createPipeline(user.repo, user.user.id, { workspaceId: user.workspace.id, name: "막힘" })).rejects.toMatchObject({
      code: "PLAN_REQUIRED",
    });
    user.repo.data.subscriptions[0]!.planCode = "creator";
    user.repo.data.subscriptions[0]!.status = "trialing";
    user.repo.data.subscriptions[0]!.trialEndsAt = new Date(Date.now() + 86400000).toISOString();
    for (let index = 0; index < 3; index += 1) {
      await createPipeline(user.repo, user.user.id, { workspaceId: user.workspace.id, name: `파이프 ${index}` });
    }
    await expect(createPipeline(user.repo, user.user.id, { workspaceId: user.workspace.id, name: "초과" })).rejects.toMatchObject({
      code: "PLAN_REQUIRED",
      details: { key: "pipelines", limit: 3 },
    });
  });

  it("blocks clients from billing and the member list", async () => {
    const user = await setupUser("client@example.com");
    user.repo.data.workspaceMembers[0]!.role = "client";
    await expect(listMembers(user.repo, user.user.id, user.workspace.id)).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSION" });
    await expect(getBilling(user.repo, user.user.id, user.workspace.id)).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSION" });
  });
});

describe("phase 3 links, approvals, and pipelines", () => {
  it("shows a connect URL once and rejects expired or revoked 7 day and 1 hour links", async () => {
    const user = await setupUser("link@example.com");
    const now = new Date("2026-06-01T00:00:00.000Z");
    const client = await createConnectLink(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "client", dmVisibility: "connector_only" }, now);
    expect(new Date(client.expiresAt).getTime() - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    const token = client.url.split("/").pop()!;
    const listed = await listConnectLinks(user.repo, user.user.id, user.workspace.id);
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(await redeemConnectLink(user.repo, token, now)).toMatchObject({ dmVisibility: "connector_only" });
    await expect(redeemConnectLink(user.repo, token, new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000 + 1))).rejects.toMatchObject({ code: "LINK_EXPIRED" });
    const ai = await createConnectLink(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "ai" }, now);
    expect(new Date(ai.expiresAt).getTime() - now.getTime()).toBe(60 * 60 * 1000);
    await revokeConnectLink(user.repo, user.user.id, ai.id, now);
    await expect(redeemConnectLink(user.repo, ai.url.split("/").pop()!, now)).rejects.toMatchObject({ code: "LINK_EXPIRED" });
    user.repo.data.subscriptions[0]!.status = "active";
    user.repo.data.subscriptions[0]!.planCode = "scheduler";
    await expect(createConnectLink(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "client" }, now)).rejects.toMatchObject({
      code: "PLAN_REQUIRED",
    });
  });

  it("reopens approval after content edits, keeps it for time-only edits, and blocks unapproved publish and download", async () => {
    const user = await setupUser("approve@example.com");
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-approve");
    await putApprovalPolicy(user.repo, user.user.id, user.workspace.id, { flow: "approve_only" });
    const now = new Date("2026-06-01T00:00:00.000Z");
    const when = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    const created = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "원래 본문", mediaIds: [] },
      publish: { mode: "schedule", scheduledAt: when },
    }, now);
    const postId = created.posts[0]!.id;
    const pending = await listApprovals(user.repo, user.user.id, user.workspace.id);
    expect(pending[0]?.state).toBe("pending_approval");
    await decideApproval(user.repo, user.user.id, pending[0]!.id, { decision: "approve" });
    const edited = await updateTrackedPostContent(user.repo, user.user.id, postId, "고친 본문");
    expect(edited.approval?.state).toBe("pending_approval");
    await decideApproval(user.repo, user.user.id, pending[0]!.id, { decision: "approve" });
    const later = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    await reschedulePost(user.repo, user.user.id, postId, later, now);
    const kept = await listApprovals(user.repo, user.user.id, user.workspace.id);
    expect(kept[0]?.state).toBe("approved");
    expect(kept[0]?.dueAt).toBe(new Date(later).toISOString());

    const immediate = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "바로 발행", mediaIds: [] },
      publish: { mode: "now" },
    });
    expect(immediate.posts[0]?.failureCode).toBe("APPROVAL_REQUIRED");

    const carousel = await createCarousel(user.repo, user.user.id, { workspaceId: user.workspace.id, source: "승인 전 카드" });
    await expect(exportCarousel(user.repo, user.user.id, carousel.carousel.id)).rejects.toBeInstanceOf(ApiError);
    await expect(exportCarousel(user.repo, user.user.id, carousel.carousel.id)).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
  });

  it("runs pipeline stages automatically or waits for approval", async () => {
    const user = await setupUser("pipe@example.com");
    const manual = await createPipeline(user.repo, user.user.id, { workspaceId: user.workspace.id, name: "기본" });
    const waiting = await runPipeline(user.repo, user.user.id, manual.id);
    expect(waiting.map((run) => [run.stage, run.state])).toEqual([
      ["collect", "done"],
      ["select", "waiting_approval"],
    ]);
    const automatic = await createPipeline(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      name: "자동",
      modes: { collect: "auto", select: "auto", produce: "auto", schedule: "auto", evaluate: "auto" },
    });
    const done = await runPipeline(user.repo, user.user.id, automatic.id);
    expect(done).toHaveLength(5);
    expect(done.every((run) => run.state === "done")).toBe(true);
    expect(done.find((run) => run.stage === "evaluate")?.score).toBeGreaterThan(0);
  });
});

describe("phase 3 inbox, analytics, links, and api", () => {
  it("enforces the 24 hour window and DM visibility", async () => {
    const user = await setupUser("inbox@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "instagram", "ig-inbox");
    await refreshInbox(user.repo, user.user.id, accountId, new Date("2026-06-01T00:00:00.000Z"));
    const conversation = user.repo.data.conversations[0]!;
    conversation.lastInboundAt = new Date("2026-05-30T00:00:00.000Z").toISOString();
    await expect(sendDirectMessage(user.repo, user.user.id, conversation.id, "늦은 답장", new Date("2026-06-01T12:00:00.000Z"))).rejects.toMatchObject({
      code: "MESSAGING_WINDOW_CLOSED",
    });
    const account = user.repo.data.socialAccounts.find((item) => item.id === accountId)!;
    account.dmVisibility = "hidden";
    expect(await listConversations(user.repo, user.user.id, user.workspace.id)).toHaveLength(0);
    account.dmVisibility = "connector_only";
    account.connectedBy = "someone-else";
    expect(await listConversations(user.repo, user.user.id, user.workspace.id)).toHaveLength(0);
    account.connectedBy = user.user.id;
    expect(await listConversations(user.repo, user.user.id, user.workspace.id)).toHaveLength(1);
  });

  it("does not run the same comment automation twice and records one lead", async () => {
    const user = await setupUser("auto@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "instagram", "ig-auto");
    const automation = await createAutomation(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      socialAccountId: accountId,
      triggerType: "comment",
      keywordMode: "keywords",
      keywords: ["가격"],
      actions: [{ type: "lead" }, { type: "public_reply", text: "안내드릴게요" }],
    });
    const first = await runAutomation(user.repo, user.user.id, automation.id, { platformId: "comment-1", text: "가격 알려주세요", email: "lead@example.com" });
    const second = await runAutomation(user.repo, user.user.id, automation.id, { platformId: "comment-1", text: "가격 알려주세요", email: "lead@example.com" });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(user.repo.data.leads).toHaveLength(1);
    expect(user.repo.data.automationRuns).toHaveLength(1);
    const ugc = await requestUgcPermission(user.repo, user.user.id, { socialAccountId: accountId, platformPostId: "ugc-1" });
    const again = await requestUgcPermission(user.repo, user.user.id, { socialAccountId: accountId, platformPostId: "ugc-1" });
    expect(ugc.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
  });

  it("compares the previous period exactly and exports csv and json", async () => {
    const user = await setupUser("stats@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-stats");
    const from = "2026-01-08T00:00:00.000Z";
    const to = "2026-01-15T00:00:00.000Z";
    const window = previousWindow(from, to);
    expect(window.previousTo).toBe(new Date(from).getTime());
    expect(window.from - window.previousFrom).toBe(window.to - window.from);
    await collectAnalytics(user.repo, user.user.id, user.workspace.id, [
      { socialAccountId: accountId, day: "2026-01-01T00:00:00.000Z", engagements: 5 },
      { socialAccountId: accountId, day: "2026-01-08T00:00:00.000Z", engagements: 10 },
      { socialAccountId: accountId, day: "2026-01-14T00:00:00.000Z", engagements: 7 },
    ]);
    const overview = await analyticsOverview(user.repo, user.user.id, user.workspace.id, from, to);
    expect(overview.comparison).toEqual(compareTotals(17, 5));
    user.repo.data.postMetrics.push({
      postId: "post-1",
      socialAccountId: accountId,
      capturedAt: from,
      views: 3,
      likes: 2,
      comments: 1,
      reposts: 0,
      quotes: 0,
      shares: 1,
      saves: 1,
      watchTimeSec: 0,
      avgRetention: 0,
    });
    const csv = await exportPostMetrics(user.repo, user.user.id, user.workspace.id, "csv");
    const json = await exportPostMetrics(user.repo, user.user.id, user.workspace.id, "json");
    expect(csv.body).toContain("post-1");
    expect(csv.body.split("\n")[0]).toContain("likes");
    expect(JSON.parse(json.body)).toEqual([expect.objectContaining({ postId: "post-1", likes: 2 })]);
  });

  it("validates link slugs and aggregates views and clicks without storing raw addresses", async () => {
    const user = await setupUser("bio@example.com");
    await expect(createLinkPage(user.repo, user.user.id, { workspaceId: user.workspace.id, slug: "NO" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    const page = await createLinkPage(user.repo, user.user.id, { workspaceId: user.workspace.id, slug: "my.brand", password: "secret" });
    await recordLinkEvent(user.repo, page.slug, { eventType: "view", visitor: "203.0.113.8" });
    await recordLinkEvent(user.repo, page.slug, { eventType: "click", visitor: "203.0.113.8" });
    await recordLinkEvent(user.repo, page.slug, { eventType: "click", visitor: "203.0.113.9" });
    expect(await linkStats(user.repo, user.user.id, page.id)).toEqual({ views: 1, clicks: 2 });
    expect(JSON.stringify(user.repo.data.linkEvents)).not.toContain("203.0.113.8");
    expect(user.repo.data.linkEvents[0]?.visitorHash).toBe(sha256("203.0.113.8"));
  });

  it("replays the same requestId and conflicts when the payload changes", async () => {
    const user = await setupUser("api@example.com");
    const key = await issueApiKey(user.repo, user.user.id, user.workspace.id, "에이전트");
    expect(key.secret.startsWith("pk_")).toBe(true);
    expect(user.repo.data.apiKeys[0]?.keyHash).not.toContain(key.secret);
    const first = await runIdempotentJob(user.repo, key.secret, "req-1", { text: "같은 글" }) as { jobId: string };
    const replay = await runIdempotentJob(user.repo, key.secret, "req-1", { text: "같은 글" }) as { jobId: string };
    expect(replay.jobId).toBe(first.jobId);
    expect(user.repo.data.apiUsage[0]?.calls).toBe(1);
    await expect(runIdempotentJob(user.repo, key.secret, "req-1", { text: "다른 글" })).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
    const now = new Date("2026-03-01T00:00:30.000Z");
    const windowStart = new Date(Math.floor(now.getTime() / 60000) * 60000).toISOString();
    user.repo.data.apiRateBuckets.push({ key: `key:${key.id}`, windowStart, count: 120 });
    await expect(runIdempotentJob(user.repo, key.secret, "req-2", { text: "한도" }, now)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(handleMcp(user.repo, `Bearer ${key.secret}`, { method: "tools/call", params: { name: "create_pipeline", arguments: { name: "한도" } } }, now)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  });

  it("applies the same permission failure to MCP and the REST job", async () => {
    const user = await setupUser("mcp@example.com");
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    const key = await issueApiKey(user.repo, user.user.id, user.workspace.id, "mcp");
    user.repo.data.workspaceMembers[0]!.role = "client";
    await expect(createPipeline(user.repo, user.user.id, { workspaceId: user.workspace.id, name: "거부" })).rejects.toMatchObject({
      code: "INSUFFICIENT_PERMISSION",
    });
    await expect(handleMcp(user.repo, `Bearer ${key.secret}`, { method: "tools/call", params: { name: "create_pipeline", arguments: { name: "거부" } } })).rejects.toMatchObject({
      code: "INSUFFICIENT_PERMISSION",
      message: "이 작업을 할 권한이 없습니다.",
    });
  });
});

describe("phase 3 reports, spy, rank, locale, and ops", () => {
  it("refreshes a competitor once a day and checks Naver keywords within the plan limit", async () => {
    const user = await setupUser("spy@example.com");
    const competitor = await trackCompetitor(user.repo, user.user.id, { workspaceId: user.workspace.id, platform: "instagram", handle: "@rival", tags: ["뷰티"] });
    const now = new Date("2026-06-01T00:00:00.000Z");
    const first = await refreshCompetitor(user.repo, user.user.id, competitor.id, now);
    expect(first.posts[0]?.isSponsored).toBeNull();
    await expect(refreshCompetitor(user.repo, user.user.id, competitor.id, new Date(now.getTime() + 60 * 60 * 1000))).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    const pro = await trackCompetitor(user.repo, user.user.id, { workspaceId: user.workspace.id, platform: "threads", handle: "pro-rival" });
    const shown = await refreshCompetitor(user.repo, user.user.id, pro.id, now);
    expect(shown.posts[0]?.isSponsored).toBe(true);

    for (let index = 0; index < 10; index += 1) {
      await createRankTarget(user.repo, user.user.id, {
        workspaceId: user.workspace.id,
        keyword: `키워드${index}`,
        targetUrl: "https://blog.example/post",
        channel: "blog",
        checkHourKst: 8,
      });
    }
    user.repo.data.subscriptions[0]!.planCode = "creator";
    await expect(createRankTarget(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      keyword: "초과",
      targetUrl: "https://blog.example/post",
      channel: "blog",
      checkHourKst: 8,
    })).rejects.toMatchObject({ code: "PLAN_REQUIRED", details: { key: "naverKeywords" } });
    const checked = await runRankChecks(user.repo, new Date("2026-06-01T08:00:00+09:00"));
    expect(checked.created.length).toBeGreaterThan(0);
    expect(checked.created[0]?.captureKey).toContain("captures/");
    const csv = await exportRanks(user.repo, user.user.id, user.workspace.id);
    expect(csv.csv).toContain("키워드0");
  });

  it("builds a monthly client report and applies localization to a language variant", async () => {
    const user = await setupUser("locale@example.com");
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    const report = await createClientReport(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      periodStart: "2026-05-01",
      periodEnd: "2026-06-01",
      logoText: "한빛",
      schedule: "monthly",
    });
    expect(report.pdfBase64.startsWith("JVBERi")).toBe(true);
    const monthly = await runMonthlyReports(user.repo, new Date("2026-07-02T00:00:00.000Z"));
    expect(monthly.created).toHaveLength(1);
    await saveLocalizationSetting(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      language: "ko",
      country: "KR",
      toneGuideline: "다정한 말투",
      closingCta: "지금 구경하기",
      requiredPhrases: ["필수 문구"],
    });
    const draft = await generateExtendedDraft(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceType: "text",
      source: "여름 신제품",
      languages: ["ko"],
    });
    expect(draft.variants[0]?.body).toContain("필수 문구");
    expect(draft.variants[0]?.body).toContain("지금 구경하기");
    expect(draft.variants[0]?.body).toContain("다정한 말투");
  });

  it("dispatches plan channels and exposes publish failure rate plus queue lag", async () => {
    const user = await setupUser("ops@example.com");
    await saveNotificationPreferences(user.repo, user.user.id, { email: true, webPush: true, kakao: true });
    dispatchPlanNotification(user.repo.data, {
      workspaceId: user.workspace.id,
      userId: user.user.id,
      kind: "publish_failed",
      subject: "실패",
      body: "게시 실패",
    });
    expect(user.repo.data.notifications.some((item) => item.channel === "kakao")).toBe(false);
    expect(user.repo.data.notifications.some((item) => item.channel === "web_push" && item.delivery === "mock")).toBe(true);
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    dispatchPlanNotification(user.repo.data, {
      workspaceId: user.workspace.id,
      userId: user.user.id,
      kind: "account_disconnected",
      subject: "끊김",
      body: "다시 연결",
    });
    expect(user.repo.data.notifications.some((item) => item.channel === "kakao" && item.delivery === "mock")).toBe(true);
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-ops");
    user.repo.data.posts.push({
      id: "post-ops",
      workspaceId: user.workspace.id,
      postGroupId: null,
      socialAccountId: accountId,
      authorId: user.user.id,
      body: "실패 글",
      mediaIds: [],
      postType: "feed",
      platformOptions: {},
      title: null,
      firstComment: null,
      status: "failed",
      scheduledAt: "2026-06-01T00:00:00.000Z",
      scheduleTimezone: "Asia/Seoul",
      publishedAt: null,
      platformPostId: null,
      platformPostUrl: null,
      failureCode: "PUBLISH_FAILED",
      failureMessage: "실패",
      isTemplate: false,
      attempt: 1,
      creditLedgerIds: [],
      version: 1,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
    });
    user.repo.data.publishJobs.push({
      id: "job-ops",
      postId: "post-ops",
      attempt: 1,
      status: "failed",
      runAfter: "2026-06-01T00:00:00.000Z",
      lockedAt: null,
      lockedBy: null,
      platformContainerId: null,
      lastError: { message: "실패" },
      idempotencyKey: "post-ops:1",
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
    });
    const alert = await scanOpsAlerts(user.repo, user.workspace.id, 0.5, new Date("2026-06-01T01:00:00.000Z"));
    expect(alert.alerted).toBe(true);
    expect(alert.rate).toBe(1);
    user.repo.data.publishJobs[0]!.status = "queued";
    const { opsDashboard } = await import("@/server/domain/phase3");
    const dashboard = await opsDashboard(user.repo, user.user.id, user.workspace.id, new Date("2026-06-01T02:00:00.000Z"));
    expect(dashboard.queueLagMs).toBe(2 * 60 * 60 * 1000);
  });
});

describe("publisher still respects approval", () => {
  it("publishes once a post is approved", async () => {
    const user = await setupUser("publish@example.com");
    user.repo.data.subscriptions[0]!.planCode = "pro";
    user.repo.data.subscriptions[0]!.status = "active";
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-go");
    await putApprovalPolicy(user.repo, user.user.id, user.workspace.id, { flow: "approve_only" });
    const now = new Date("2026-06-01T00:00:00.000Z");
    const when = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    const created = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [accountId],
      common: { text: "승인 후 발행", mediaIds: [] },
      publish: { mode: "schedule", scheduledAt: when },
    }, now);
    const request = (await listApprovals(user.repo, user.user.id, user.workspace.id)).find((item) => item.targetId === created.posts[0]!.id)!;
    await decideApproval(user.repo, user.user.id, request.id, { decision: "approve" });
    const published = await runPublisher(user.repo, { now: new Date(now.getTime() + 11 * 60 * 1000) });
    expect(published.processed).toContain(created.posts[0]!.id);
    expect(user.repo.data.posts.find((item) => item.id === created.posts[0]!.id)?.status).toBe("published");
  });
});
