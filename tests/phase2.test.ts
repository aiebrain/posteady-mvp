import { readFileSync } from "fs";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/errors";
import {
  assertAdjacentBoardMove,
  assertBulkRowCount,
  assertLongformLimits,
  buildOccurrenceDates,
  checkCopy,
  detectAffiliate,
  emailChannel,
  ensureAffiliateDisclosure,
  exportOpml,
  highlightMarkup,
  ideaSourceLimit,
  learnRepeatedEdits,
  longformAnalysisCredits,
  parseFeedXml,
  parseOpml,
  quoteWriting,
  reminderDates,
  renderCreditCost,
  resolveShareTarget,
  simplePdf,
  sourceIsDue,
  unzipStore,
  videoContentHash,
  zipStore,
} from "@/lib/phase2/rules";
import { availableCredits } from "@/server/domain/credits";
import {
  advanceBoard,
  createIdeaSource,
  createMaterial,
  effectiveBrandRules,
  fetchIdeaSource,
  generateExtendedDraft,
  importOpml,
  learnPersona,
  recycleIdeaItem,
  runCheck,
  saveBrandRules,
} from "@/server/domain/phase2-content";
import {
  analyzeLongform,
  cancelRecurring,
  continueThread,
  createCarousel,
  createRecurring,
  createReel,
  exportCarousel,
  findNextOpenSlot,
  importBulk,
  renderVideo,
  runAutoReposts,
  savePostingSlots,
  saveShare,
  scheduleAutoRepost,
  updateVideoTimeline,
} from "@/server/domain/phase2-ops";
import { createPosts } from "@/server/domain/posts";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { publisherTrace, resetPublisherTrace } from "@/server/publish/adapters";
import { runPublisher } from "@/server/publish/worker";
import { setRepositoryForTests } from "@/server/repository";
import type { Platform } from "@/lib/platforms";
import { setupUser } from "./helpers";

afterEach(() => {
  setRepositoryForTests(null);
  resetPublisherTrace();
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_URL;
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
      samplePostCount: 8,
    },
    tokens: { accessToken: `token-${id}` },
  });
  return result.account.id;
}

describe("phase 2 rules", () => {
  it("moves the studio board only one stage at a time", () => {
    expect(() => assertAdjacentBoardMove("idea", "draft")).not.toThrow();
    expect(() => assertAdjacentBoardMove("draft", "scheduled")).not.toThrow();
    expect(() => assertAdjacentBoardMove("scheduled", "published")).not.toThrow();
    expect(() => assertAdjacentBoardMove("idea", "published")).toThrow(ApiError);
    expect(() => assertAdjacentBoardMove("published", "idea")).toThrow(ApiError);
  });

  it("parses RSS and OPML and enforces source limits", () => {
    const feed = parseFeedXml(`<rss><channel><title>뉴스</title><item><guid>a-1</guid><title>봄 캠페인</title><description>새 소재</description><link>https://example.com/a</link></item></channel></rss>`);
    expect(feed.title).toBe("뉴스");
    expect(feed.items[0]?.externalId).toBe("a-1");
    const opml = `<opml><body><outline text="블로그" title="블로그" type="rss" xmlUrl="https://example.com/rss.xml"/><outline text="유튜브" type="youtube" xmlUrl="https://example.com/yt"/></body></opml>`;
    expect(parseOpml(opml).map((row) => row.sourceType)).toEqual(["rss", "youtube"]);
    expect(exportOpml(parseOpml(opml))).toContain("xmlUrl=\"https://example.com/rss.xml\"");
    expect(ideaSourceLimit("scheduler")).toBe(0);
    expect(ideaSourceLimit("creator")).toBe(15);
    expect(ideaSourceLimit("pro")).toBe(50);
    expect(ideaSourceLimit("factory")).toBe(200);
    expect(sourceIsDue(null, "rss")).toBe(true);
    expect(sourceIsDue(new Date().toISOString(), "instagram")).toBe(false);
  });

  it("quotes extended writing from the credit table", () => {
    expect(quoteWriting({ sourceType: "link", channels: 1, fileCount: 1, languages: 1 })).toBe(10);
    expect(quoteWriting({ sourceType: "link", channels: 3, fileCount: 1, languages: 1 })).toBe(20);
    expect(quoteWriting({ sourceType: "text", channels: 1, fileCount: 1, languages: 2 })).toBe(10);
    expect(quoteWriting({ sourceType: "file", channels: 2, fileCount: 2, languages: 1 })).toBe(35);
    expect(quoteWriting({ sourceType: "link", channels: 1, fileCount: 1, languages: 1, ocr: true })).toBe(15);
    expect(quoteWriting({ sourceType: "text", channels: 1, fileCount: 1, languages: 1, action: "regenerate" })).toBe(5);
    expect(quoteWriting({ sourceType: "text", channels: 1, fileCount: 1, languages: 1, action: "recycle" })).toBe(5);
    expect(quoteWriting({ sourceType: "text", channels: 1, fileCount: 1, languages: 1, action: "remix" })).toBe(10);
  });

  it("checks brand rules, spelling, claims, and affiliate disclosure", () => {
    const rules = {
      properNouns: [{ from: "포스티디", to: "포스테디" }],
      forbiddenWords: ["공짜"],
      requiredPhrases: [{ text: "#저장", placement: "end" as const }],
      claimPatterns: ["완치"],
    };
    const issues = checkCopy("포스티디는 공짜로 완치됩니다. 갈께요", rules, { spelling: true, claims: true });
    expect(issues.map((issue) => issue.kind)).toEqual(expect.arrayContaining(["proper_noun", "forbidden", "required", "spelling", "claim"]));
    expect(highlightMarkup("공짜", issues.filter((issue) => issue.kind === "forbidden"))).toContain("<mark");
    expect(checkCopy("国과 國이 섞임", { ...rules, forbiddenWords: [], requiredPhrases: [], properNouns: [], claimPatterns: [] }).some((issue) => issue.kind === "script_mix")).toBe(true);
    expect(detectAffiliate("https://www.coupang.com/vp/products/1")).toBe("coupang");
    expect(ensureAffiliateDisclosure("링크 https://www.coupang.com/vp/products/1")).toContain("쿠팡 파트너스");
    expect(ensureAffiliateDisclosure("https://toss.im/shopping/share/1")).toContain("토스쇼핑");
    expect(ensureAffiliateDisclosure("https://shopping.naver.com/connect/1")).toContain("네이버 쇼핑 커넥트");
  });

  it("rejects bulk files over 200 rows and recurring runs over 60", () => {
    expect(() => assertBulkRowCount(200)).not.toThrow();
    expect(() => assertBulkRowCount(201)).toThrow(/200/);
    expect(buildOccurrenceDates({ start: new Date("2026-12-22T00:00:00Z"), unit: "day", interval: 1, weekdays: [], count: 3 })).toHaveLength(3);
    expect(() => buildOccurrenceDates({ start: new Date("2026-12-22T00:00:00Z"), unit: "day", interval: 1, weekdays: [], count: 61 })).toThrow(/60/);
    expect(reminderDates(new Date("2026-12-31T00:00:00Z"))).toHaveLength(7);
    expect(() => assertLongformLimits(10800, 10 * 1024 * 1024 * 1024)).not.toThrow();
    expect(() => assertLongformLimits(10801, 1000)).toThrow(/3시간/);
    expect(() => assertLongformLimits(60, 10 * 1024 * 1024 * 1024 + 1)).toThrow(/10GB/);
    expect(longformAnalysisCredits(120)).toBe(12);
    expect(longformAnalysisCredits(30)).toBe(11);
    const hash = videoContentHash({ script: "같은 대본" });
    expect(renderCreditCost(12, hash, hash)).toBe(0);
    expect(renderCreditCost(12, hash, videoContentHash({ script: "다른 대본" }))).toBe(5);
    expect(renderCreditCost(120, null, "x")).toBe(10);
  });

  it("routes shares and keeps unknown mail on the log channel", () => {
    expect(resolveShareTarget({ url: "https://example.com" })).toBe("idea");
    expect(resolveShareTarget({ intent: "draft", text: "메모" })).toBe("draft");
    expect(resolveShareTarget({ fileName: "photo.jpg" })).toBe("media");
    expect(emailChannel()).toBe("log");
    const manifest = JSON.parse(readFileSync(path.join(process.cwd(), "public/manifest.webmanifest"), "utf8")) as { share_target: { action: string; method: string }; lang: string };
    expect(manifest.lang).toBe("ko");
    expect(manifest.share_target).toMatchObject({ action: "/api/share", method: "POST" });
    expect(readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8")).toContain("install");
  });
});

describe("phase 2 workflows", () => {
  it("creates materials and advances the board without skipping a column", async () => {
    const user = await setupUser("studio@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-board");
    const made = await createMaterial(user.repo, user.user.id, { workspaceId: user.workspace.id, mode: "auto_search", query: "봄" });
    expect(made.creditsCharged).toBe(0);
    expect(made.ideas.length).toBeGreaterThan(1);
    const ideaId = made.ideas[0]!.id;
    await expect(advanceBoard(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "idea", id: ideaId, to: "published" })).rejects.toThrow(/한 단계/);
    const drafted = await advanceBoard(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "idea", id: ideaId, to: "draft" });
    const scheduled = await advanceBoard(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      kind: "draft",
      id: drafted.draftId,
      to: "scheduled",
      accountId,
      scheduledAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
    expect(scheduled.stage).toBe("scheduled");
    const published = await advanceBoard(user.repo, user.user.id, { workspaceId: user.workspace.id, kind: "draft", id: drafted.draftId, to: "published" });
    expect(published.stage).toBe("published");
  });

  it("enforces feed source limits and recycles an item", async () => {
    const user = await setupUser("feeds@example.com");
    user.repo.data.subscriptions[0]!.planCode = "creator";
    for (let index = 0; index < 15; index += 1) {
      await createIdeaSource(user.repo, user.user.id, { workspaceId: user.workspace.id, sourceType: "rss", url: `https://example.com/feed-${index}.xml` });
    }
    await expect(createIdeaSource(user.repo, user.user.id, { workspaceId: user.workspace.id, sourceType: "rss", url: "https://example.com/feed-extra.xml" })).rejects.toMatchObject({ code: "PLAN_REQUIRED" });
    user.repo.data.ideaSources.splice(0, user.repo.data.ideaSources.length);
    const imported = await importOpml(user.repo, user.user.id, user.workspace.id, `<opml><body>${Array.from({ length: 3 }, (_, index) => `<outline title="피드${index}" type="rss" xmlUrl="https://example.com/opml-${index}.xml"/>`).join("")}</body></opml>`);
    expect(imported.sources).toHaveLength(3);
    const sourceId = imported.sources[0]!.id;
    const fetched = await fetchIdeaSource(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceId,
      xml: `<rss><channel><item><guid>item-1</guid><title>수집 글</title><description>본문</description><link>https://example.com/post</link></item></channel></rss>`,
      force: true,
    });
    expect(fetched.items).toHaveLength(1);
    const recycled = await recycleIdeaItem(user.repo, user.user.id, fetched.items[0]!.id);
    expect(recycled.creditsCharged).toBe(0);
    expect(recycled.draftId).toBeTruthy();
    user.repo.data.subscriptions[0]!.planCode = "scheduler";
    await expect(createIdeaSource(user.repo, user.user.id, { workspaceId: user.workspace.id, sourceType: "rss", url: "https://example.com/nope.xml" })).rejects.toMatchObject({ code: "PLAN_REQUIRED" });
  });

  it("charges extended drafts, refunds failures, and applies learned edits plus affiliate copy", async () => {
    const user = await setupUser("write@example.com");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const linked = await generateExtendedDraft(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceType: "link",
      source: "https://www.coupang.com/vp/products/9 봄 세일",
      channels: ["threads", "x", "linkedin"],
      languages: ["ko", "en"],
      length: "short",
      requiredPhrases: ["#저장"],
    });
    expect(linked.creditsCharged).toBe(25);
    expect(linked.variants).toHaveLength(6);
    expect(linked.variants[0]?.body).toContain("쿠팡 파트너스");
    expect(linked.variants[0]?.body).toContain("#저장");
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 25);
    await expect(generateExtendedDraft(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceType: "text",
      source: "실패 [[fail]]",
      action: "regenerate",
    })).rejects.toThrow(/돌려드렸/);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 25);
  });

  it("learns repeated edits and overrides brand rules per account group", async () => {
    const user = await setupUser("brand@example.com");
    const { analyzePersona } = await import("@/server/domain/personas");
    const persona = await analyzePersona(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      method: "brand_description",
      brandText: "차분한 뷰티 브랜드",
      slot: "A",
      name: "브랜드",
    });
    const learned = await learnPersona(user.repo, user.user.id, persona.persona.id, {
      samples: [
        { before: "고객님", after: "여러분" },
        { before: "고객님", after: "여러분" },
      ],
      likes: ["짧은 문장"],
    });
    expect(learned.learnedEdits).toEqual(["고객님 → 여러분"]);
    expect(learnRepeatedEdits([{ before: "A", after: "B" }, { before: "A", after: "C" }])).toEqual([]);
    const group = { id: "group-1", workspaceId: user.workspace.id, name: "국내", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    user.repo.data.accountGroups.push(group);
    await saveBrandRules(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      rules: { properNouns: [], forbiddenWords: ["공짜"], requiredPhrases: [], claimPatterns: [] },
    });
    await saveBrandRules(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountGroupId: group.id,
      rules: { properNouns: [], forbiddenWords: ["최고"], requiredPhrases: [], claimPatterns: [] },
    });
    expect(effectiveBrandRules(user.repo.data, user.workspace.id, null).forbiddenWords).toEqual(["공짜"]);
    expect(effectiveBrandRules(user.repo.data, user.workspace.id, group.id).forbiddenWords).toEqual(["최고"]);
    const spelling = await runCheck(user.repo, user.user.id, { workspaceId: user.workspace.id, text: "갈께요", kind: "spelling" });
    expect(spelling.creditsCharged).toBe(2);
    expect(spelling.issues.some((issue) => issue.suggestion === "갈게요")).toBe(true);
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    await expect(runCheck(user.repo, user.user.id, { workspaceId: user.workspace.id, text: "[[fail]]", kind: "spelling" })).rejects.toThrow(/돌려드렸/);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before);
    const draft = await generateExtendedDraft(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceType: "text",
      source: "고객님 안녕하세요",
      personaId: persona.persona.id,
    });
    expect(draft.variants[0]?.body.includes("고객님")).toBe(false);
  });

  it("resumes a thread after a partial failure and posts the first comment", async () => {
    const user = await setupUser("thread@example.com");
    const threads = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-thread");
    const linkedin = await connect(user.repo, user.user.id, user.workspace.id, "linkedin", "li-comment");
    const created = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [threads],
      common: { text: "첫 글", mediaIds: [] },
      threadSegments: ["[[fail:중간]]", "마지막 글"],
      publish: { mode: "now" },
    });
    const postId = created.posts[0]!.id;
    const segments = user.repo.data.postSegments.filter((segment) => segment.postId === postId).sort((a, b) => a.position - b.position);
    expect(segments.map((segment) => segment.status)).toEqual(["published", "failed", "queued"]);
    expect(created.posts[0]?.canResumeThread).toBe(true);
    const failed = segments[1]!;
    failed.body = "다시 올린 중간 글";
    const resumed = await continueThread(user.repo, user.user.id, postId);
    expect(resumed.segments.every((segment) => segment.status === "published")).toBe(true);
    expect(user.repo.data.posts.find((post) => post.id === postId)?.status).toBe("published");

    const commented = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [linkedin],
      common: { text: "문서 없이 피드", mediaIds: [] },
      overrides: { [linkedin]: { firstComment: "구매 링크는 여기" } },
      publish: { mode: "now" },
    });
    expect(commented.posts[0]?.firstCommentStatus).toBe("posted");

    const unknown = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [linkedin],
      common: { text: "확인 [[unknown]]", mediaIds: [] },
      publish: { mode: "now" },
    });
    expect(unknown.posts[0]?.status).toBe("needs_check");
    expect(user.repo.data.notifications.filter((notice) => notice.kind === "publish_unknown").every((notice) => notice.channel === "log")).toBe(true);
    const unknownId = unknown.posts[0]!.id;
    resetPublisherTrace();
    await runPublisher(user.repo, { workspaceId: user.workspace.id });
    await runPublisher(user.repo, { workspaceId: user.workspace.id });
    expect(publisherTrace().filter((call) => call.postId === unknownId)).toHaveLength(0);
    expect(user.repo.data.publishJobs.find((job) => job.postId === unknownId)?.status).toBe("unknown");
  });

  it("fills the next open slot, rejects 201 bulk rows, and returns row errors", async () => {
    const user = await setupUser("queue@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "threads", "th-queue");
    await savePostingSlots(user.repo, user.user.id, {
      accountId,
      slots: [
        { weekday: 1, localTime: "18:00" },
        { weekday: 2, localTime: "09:00" },
      ],
    });
    const now = new Date("2026-12-21T00:00:00Z");
    const first = findNextOpenSlot(user.repo.data, accountId, now);
    expect(first).toBe("2026-12-21T09:00:00.000Z");
    user.repo.data.posts.push({
      id: "taken-slot",
      workspaceId: user.workspace.id,
      postGroupId: null,
      socialAccountId: accountId,
      authorId: user.user.id,
      body: "차지",
      mediaIds: [],
      postType: "feed",
      platformOptions: {},
      title: null,
      firstComment: null,
      status: "scheduled",
      scheduledAt: first,
      scheduleTimezone: "Asia/Seoul",
      publishedAt: null,
      platformPostId: null,
      platformPostUrl: null,
      failureCode: null,
      failureMessage: null,
      isTemplate: false,
      attempt: 1,
      creditLedgerIds: [],
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    expect(findNextOpenSlot(user.repo.data, accountId, now)).not.toBe(first);

    const header = "계정,본문,미디어,예약 시각,첫 댓글,게시 유형,제목,공개 범위";
    const tooMany = [header, ...Array.from({ length: 201 }, () => `${"th-queue"},본문,,,,,feed,,`)].join("\n");
    await expect(importBulk(user.repo, user.user.id, { workspaceId: user.workspace.id, fileName: "big.csv", csv: tooMany, now })).rejects.toMatchObject({ code: "BULK_ROW_LIMIT" });
    expect(user.repo.data.posts.filter((post) => post.body === "본문")).toHaveLength(0);
    const when = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const csv = [header, `th-queue,좋은 글,,${when},,feed,,`, `없는계정,본문,,${when},,feed,,`, `th-queue,,,${when},,feed,,`].join("\n");
    const imported = await importBulk(user.repo, user.user.id, { workspaceId: user.workspace.id, fileName: "rows.csv", csv, now });
    expect(imported.posts).toHaveLength(1);
    expect(imported.import.rowErrors.map((error) => error.field).sort()).toEqual(["계정", "본문"]);

    const sheet = zipStore([
      { name: "xl/sharedStrings.xml", data: Buffer.from("<sst><si><t>계정</t></si><si><t>본문</t></si><si><t>th-queue</t></si><si><t>엑셀 글</t></si></sst>") },
      { name: "xl/worksheets/sheet1.xml", data: Buffer.from('<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="s"><v>2</v></c><c t="s"><v>3</v></c></row></sheetData></worksheet>') },
    ]);
    expect(unzipStore(sheet).map((entry) => entry.name)).toContain("xl/worksheets/sheet1.xml");
    const excel = await importBulk(user.repo, user.user.id, { workspaceId: user.workspace.id, fileName: "rows.xlsx", csv: "", bytes: sheet, now });
    expect(excel.posts.map((post) => post.body)).toEqual(["엑셀 글"]);
  });

  it("charges every X occurrence up front and refunds the ones still open", async () => {
    const user = await setupUser("repeat@example.com");
    const accountId = await connect(user.repo, user.user.id, user.workspace.id, "x", "x-repeat");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const series = await createRecurring(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountId,
      body: "매주 같은 이야기",
      unit: "day",
      interval: 1,
      count: 3,
      start: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    expect(series.occurrences).toBe(3);
    expect(series.creditsCharged).toBe(6);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 6);
    const reminders = await createRecurring(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountId,
      body: "행사 안내",
      kind: "event_reminder",
      eventAt: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(reminders.occurrences).toBe(7);
    expect(reminders.creditsCharged).toBe(14);
    series.posts[0]!.status = "published";
    series.posts[0]!.publishedAt = new Date().toISOString();
    const canceled = await cancelRecurring(user.repo, user.user.id, series.series.id);
    expect(canceled.refunded).toBeGreaterThan(0);
    const spent = user.repo.data.creditLedger.filter((row) => row.refId === series.posts[0]!.id && row.status === "charged" && row.delta < 0);
    expect(spent).toHaveLength(1);
    const repost = await scheduleAutoRepost(user.repo, user.user.id, { postId: series.posts[0]!.id, delayMinutes: 0, now: new Date() });
    expect(repost.status).toBe("planned");
    const ran = await runAutoReposts(user.repo, new Date(Date.now() + 60 * 1000));
    expect(ran.find((row) => row.id === repost.id)?.status).toBe("reposted");
  });

  it("charges 20 for card news and exports a zip and pdf", async () => {
    const user = await setupUser("cards@example.com");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const created = await createCarousel(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      source: "표지 문장\n문제\n해결",
      ratio: "9:16",
    });
    expect(created.creditsCharged).toBe(20);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 20);
    const exported = await exportCarousel(user.repo, user.user.id, created.carousel.id);
    expect(exported.zip.subarray(0, 2).toString()).toBe("PK");
    expect(exported.pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const svg = unzipStore(exported.zip).find((entry) => entry.name.endsWith(".svg"));
    expect(svg?.data.toString("utf8")).toContain("표지 문장");
    expect(simplePdf(["hello"]).subarray(0, 5).toString()).toBe("%PDF-");
    await expect(createCarousel(user.repo, user.user.id, { workspaceId: user.workspace.id, source: "실패 [[fail]]", ratio: "1:1" })).rejects.toThrow(/돌려드렸/);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 20);
  });

  it("re-renders an unchanged reel for free and rejects oversized longform", async () => {
    const user = await setupUser("video@example.com");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const reel = await createReel(user.repo, user.user.id, { workspaceId: user.workspace.id, source: "한 장면" });
    expect(reel.creditsCharged).toBe(10);
    const first = await renderVideo(user.repo, user.user.id, reel.video.id);
    expect(first.render.width).toBe(1080);
    expect(first.render.height).toBe(1920);
    expect(first.render.bytes).toBeGreaterThan(32);
    expect(first.creditsCharged).toBe(5);
    const second = await renderVideo(user.repo, user.user.id, reel.video.id);
    expect(second.creditsCharged).toBe(0);
    await updateVideoTimeline(user.repo, user.user.id, reel.video.id, { script: "고친 대본입니다" });
    const third = await renderVideo(user.repo, user.user.id, reel.video.id);
    expect(third.creditsCharged).toBe(5);
    await expect(analyzeLongform(user.repo, user.user.id, { workspaceId: user.workspace.id, durationSec: 10801, bytes: 1000 })).rejects.toThrow(/3시간/);
    await expect(analyzeLongform(user.repo, user.user.id, { workspaceId: user.workspace.id, durationSec: 60, bytes: 10 * 1024 * 1024 * 1024 + 1 })).rejects.toThrow(/10GB/);
    const analyzed = await analyzeLongform(user.repo, user.user.id, { workspaceId: user.workspace.id, fileName: "talk.mp4", durationSec: 120, bytes: 50_000_000 });
    expect(analyzed.creditsCharged).toBe(12);
    expect(analyzed.clips.length).toBeGreaterThan(0);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 10 - 5 - 5 - 12);
  });

  it("saves a share target into an idea, a draft, or the media library", async () => {
    const user = await setupUser("share@example.com");
    const before = availableCredits(user.repo.data.creditGrants, user.organization.id);
    const idea = await saveShare(user.repo, user.user.id, { workspaceId: user.workspace.id, url: "https://example.com/story", title: "공유" });
    expect(idea.destination).toBe("idea");
    expect(idea.creditsCharged).toBe(0);
    const media = await saveShare(user.repo, user.user.id, { workspaceId: user.workspace.id, fileName: "cut.jpg", mimeType: "image/jpeg", bytes: 1200 });
    expect(media.destination).toBe("media");
    const draft = await saveShare(user.repo, user.user.id, { workspaceId: user.workspace.id, intent: "draft", text: "공유한 문장", url: "https://example.com/a" });
    expect(draft.destination).toBe("draft");
    expect(draft.creditsCharged).toBe(10);
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(before - 10);
  });
});
