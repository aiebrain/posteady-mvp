import { ApiError } from "@/lib/errors";
import { applyLocalization } from "@/lib/phase3/rules";
import { uid } from "@/lib/ids";
import {
  applyLearnedEdits,
  assertAdjacentBoardMove,
  checkCopy,
  detectAffiliate,
  EMPTY_BRAND_RULES,
  ensureAffiliateDisclosure,
  exportOpml,
  fetchIntervalMinutes,
  highlightMarkup,
  ideaSourceLimit,
  isIdeaSourceType,
  learnRepeatedEdits,
  mergeBrandRules,
  mergeLikes,
  parseFeedXml,
  parseOpml,
  quoteWriting,
  sourceIsDue,
  type BoardStage,
  type BrandRuleSet,
  type TextViolation,
} from "@/lib/phase2/rules";
import type { Platform } from "@/lib/platforms";
import type { Repository } from "@/server/repository";
import type { AppData, BrandRuleRecord, DraftRecord, IdeaRecord, IdeaSourceRecord, PersonaRecord } from "@/server/repository/types";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge, applyRefund } from "@/server/domain/credits";

function iso(date = new Date()): string {
  return date.toISOString();
}

const DEMO_FEED = `<?xml version="1.0"?><rss><channel><title>데모 피드</title><item><guid>demo-1</guid><title>이번 주 소재</title><description>고객이 자주 묻는 질문에서 글을 시작합니다.</description><link>https://example.com/ideas/1</link><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate></item></channel></rss>`;

function planCode(data: AppData, workspaceId: string): string {
  const workspace = workspaceOrThrow(data, workspaceId);
  return data.subscriptions.find((item) => item.organizationId === workspace.organizationId)?.planCode ?? "scheduler";
}

function assertSourceRoom(data: AppData, workspaceId: string, adding: number) {
  const limit = ideaSourceLimit(planCode(data, workspaceId));
  const usage = data.ideaSources.filter((source) => source.workspaceId === workspaceId).length;
  if (limit <= 0 || usage + adding > limit) {
    throw new ApiError(403, "PLAN_REQUIRED", limit <= 0 ? "이 플랜에서는 아이디어 소스를 등록할 수 없습니다." : `아이디어 소스는 워크스페이스당 ${limit}개까지입니다.`, {
      key: "ideaSources",
      limit,
      usage,
    });
  }
}

export async function createMaterial(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    mode: "auto_search" | "manual_search" | "ai_create" | "file";
    query?: string;
    personaId?: string | null;
    fileName?: string;
    text?: string;
  },
) {
  const query = input.query?.trim() || input.text?.trim() || "";
  if (input.mode !== "auto_search" && !query && !input.fileName) {
    throw new ApiError(422, "VALIDATION_ERROR", "소재를 만들 검색어, 설명 또는 파일이 필요합니다.");
  }
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const persona = input.personaId ? data.personas.find((item) => item.id === input.personaId && item.workspaceId === input.workspaceId) : undefined;
    if (input.personaId && !persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    const topic = persona?.coreTopics[0] || "브랜드 이야기";
    const seeds =
      input.mode === "auto_search"
        ? [`${topic} 현장 메모`, `${topic} 질문 세 가지`, `${topic} 전후 비교`]
        : input.mode === "file"
          ? [input.fileName || "업로드 파일"]
          : [query.slice(0, 80) || "새 소재"];
    const created = seeds.map((title) => {
      const idea: IdeaRecord = {
        id: uid(),
        workspaceId: input.workspaceId,
        origin: input.mode,
        inputType: input.mode === "file" ? "file" : input.mode === "ai_create" ? "prompt" : "search",
        inputRef: { query, fileName: input.fileName ?? null },
        title,
        summary: input.mode === "ai_create" ? `${title}을 독자가 저장할 각도로 풀어 씁니다.` : `${title}에서 바로 초안을 만들 수 있습니다.`,
        angle: persona?.hookStyle || "첫 문장에 결론",
        status: "new",
        draftId: null,
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.ideas.push(idea);
      return idea;
    });
    return { ideas: created, creditsCharged: 0 };
  });
}

export async function listBoard(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const ideas = data.ideas
      .filter((idea) => idea.workspaceId === workspaceId && idea.status === "new")
      .map((idea) => ({ id: idea.id, kind: "idea" as const, stage: "idea" as const, title: idea.title, body: idea.summary, origin: idea.origin }));
    const drafts = data.drafts
      .filter((draft) => draft.workspaceId === workspaceId)
      .map((draft) => ({
        id: draft.id,
        kind: "draft" as const,
        stage: draft.boardStage,
        title: draft.sourceLabel,
        body: data.draftVariants.find((variant) => variant.draftId === draft.id)?.body ?? "",
        origin: draft.sourceType,
      }));
    return { columns: { idea: ideas, draft: drafts.filter((card) => card.stage === "draft"), scheduled: drafts.filter((card) => card.stage === "scheduled"), published: drafts.filter((card) => card.stage === "published") } };
  });
}

export async function advanceBoard(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; kind: "idea" | "draft"; id: string; to: BoardStage; accountId?: string | null; scheduledAt?: string | null },
) {
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    if (input.kind === "idea") {
      const idea = data.ideas.find((item) => item.id === input.id && item.workspaceId === input.workspaceId);
      if (!idea || idea.status !== "new") throw new ApiError(404, "NOT_FOUND", "소재를 찾을 수 없습니다.");
      assertAdjacentBoardMove("idea", input.to);
      const draft = pushDraft(data, {
        workspaceId: input.workspaceId,
        userId,
        personaId: null,
        sourceType: "text",
        sourceLabel: idea.title,
        body: `${idea.title}\n\n${idea.summary}`,
        credits: 0,
        ideaId: idea.id,
      });
      idea.status = "used";
      idea.draftId = draft.id;
      idea.updatedAt = iso();
      return { stage: "draft" as const, draftId: draft.id };
    }
    const draft = data.drafts.find((item) => item.id === input.id && item.workspaceId === input.workspaceId);
    if (!draft) throw new ApiError(404, "NOT_FOUND", "초안을 찾을 수 없습니다.");
    assertAdjacentBoardMove(draft.boardStage, input.to);
    draft.boardStage = input.to;
    draft.updatedAt = iso();
    if (input.to === "scheduled") {
      if (!input.accountId) throw new ApiError(422, "VALIDATION_ERROR", "예약 단계로 옮기려면 계정이 필요합니다.");
      const account = data.socialAccounts.find((item) => item.id === input.accountId && item.workspaceId === input.workspaceId);
      if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
      const when = input.scheduledAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const body = data.draftVariants.find((variant) => variant.draftId === draft.id)?.body ?? "";
      data.posts.push({
        id: uid(),
        workspaceId: input.workspaceId,
        postGroupId: null,
        socialAccountId: account.id,
        authorId: userId,
        body,
        mediaIds: [],
        postType: "feed",
        platformOptions: { draftId: draft.id },
        title: null,
        firstComment: null,
        status: "scheduled",
        scheduledAt: when,
        scheduleTimezone: workspaceOrThrow(data, input.workspaceId).timezone,
        publishedAt: null,
        platformPostId: null,
        platformPostUrl: null,
        failureCode: null,
        failureMessage: null,
        isTemplate: false,
        attempt: 1,
        creditLedgerIds: [],
        version: 1,
        createdAt: iso(),
        updatedAt: iso(),
      });
    }
    if (input.to === "published") {
      const linked = data.posts.find((post) => post.platformOptions.draftId === draft.id);
      if (linked && linked.status === "scheduled") {
        linked.status = "published";
        linked.publishedAt = iso();
        linked.platformPostId = `board_${linked.id.slice(0, 8)}`;
        linked.updatedAt = iso();
      }
    }
    return { stage: draft.boardStage, draftId: draft.id };
  });
}

function pushDraft(
  data: AppData,
  input: {
    workspaceId: string;
    userId: string;
    personaId: string | null;
    sourceType: "link" | "text" | "file";
    sourceLabel: string;
    body: string;
    credits: number;
    ideaId?: string | null;
    platform?: Platform | null;
    language?: string;
    instructions?: string;
    ledgerIds?: string[];
    lengthMode?: "short" | "persona" | "full";
    requiredPhrases?: string[];
    productIds?: string[];
    claimCheck?: DraftRecord["claimCheck"];
  },
): DraftRecord {
  const draft: DraftRecord = {
    id: uid(),
    workspaceId: input.workspaceId,
    personaId: input.personaId,
    boardStage: "draft",
    sourceType: input.sourceType,
    sourceLabel: input.sourceLabel,
    instructions: input.instructions ?? "",
    version: 1,
    creditsCharged: input.credits,
    ideaId: input.ideaId ?? null,
    lengthMode: input.lengthMode,
    requiredPhrases: input.requiredPhrases,
    productIds: input.productIds,
    ledgerIds: input.ledgerIds,
    claimCheck: input.claimCheck,
    createdBy: input.userId,
    createdAt: iso(),
    updatedAt: iso(),
  };
  data.drafts.push(draft);
  data.draftVariants.push({
    id: uid(),
    draftId: draft.id,
    platform: input.platform ?? null,
    language: input.language ?? "ko",
    body: input.body,
  });
  return draft;
}

export async function listIdeaSources(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.ideaSources.filter((source) => source.workspaceId === workspaceId);
  });
}

export async function createIdeaSource(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; sourceType: string; url: string; title?: string },
) {
  if (!isIdeaSourceType(input.sourceType)) throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 소스 종류입니다.");
  if (!/^https?:\/\//i.test(input.url) && !input.url.startsWith("demo:")) {
    throw new ApiError(422, "VALIDATION_ERROR", "소스 주소는 http(s) URL이어야 합니다.");
  }
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    assertSourceRoom(data, input.workspaceId, 1);
    const sourceType = input.sourceType;
    if (!isIdeaSourceType(sourceType)) throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 소스 종류입니다.");
    const source: IdeaSourceRecord = {
      id: uid(),
      workspaceId: input.workspaceId,
      sourceType,
      url: input.url.trim(),
      title: input.title?.trim() || input.url.trim(),
      isCompetitor: false,
      lastFetchedAt: null,
      fetchStatus: null,
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.ideaSources.push(source);
    return source;
  });
}

export async function fetchIdeaSource(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; sourceId?: string; xml?: string; now?: Date; force?: boolean },
) {
  const now = input.now ?? new Date();
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const sources = data.ideaSources.filter((source) => source.workspaceId === input.workspaceId && (!input.sourceId || source.id === input.sourceId));
    if (input.sourceId && sources.length === 0) throw new ApiError(404, "NOT_FOUND", "소스를 찾을 수 없습니다.");
    const ingested = [];
    for (const source of sources) {
      if (!input.force && !input.xml && !sourceIsDue(source.lastFetchedAt, source.sourceType, now)) continue;
      const xml = input.xml || (source.url.startsWith("demo:") ? DEMO_FEED : DEMO_FEED);
      const feed = parseFeedXml(xml);
      source.title = source.title || feed.title;
      source.lastFetchedAt = iso(now);
      source.fetchStatus = input.xml || source.url.startsWith("demo:") ? "ok" : "demo";
      source.updatedAt = iso(now);
      for (const item of feed.items) {
        if (data.ideaItems.some((existing) => existing.sourceId === source.id && existing.externalId === item.externalId)) continue;
        const row = {
          id: uid(),
          sourceId: source.id,
          workspaceId: source.workspaceId,
          externalId: item.externalId,
          title: item.title,
          body: item.body,
          url: item.url,
          media: [],
          publishedAt: item.publishedAt,
          metrics: {},
          createdAt: iso(now),
        };
        data.ideaItems.push(row);
        ingested.push(row);
      }
    }
    return { items: ingested, intervalMinutes: sources[0] ? fetchIntervalMinutes(sources[0].sourceType) : 30 };
  });
}

export async function importOpml(repo: Repository, userId: string, workspaceId: string, xml: string) {
  const outlines = parseOpml(xml);
  if (outlines.length === 0) throw new ApiError(422, "VALIDATION_ERROR", "가져올 OPML 피드가 없습니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    const limit = ideaSourceLimit(planCode(data, workspaceId));
    const usage = data.ideaSources.filter((source) => source.workspaceId === workspaceId).length;
    if (limit <= 0) {
      throw new ApiError(403, "PLAN_REQUIRED", "이 플랜에서는 아이디어 소스를 등록할 수 없습니다.", { key: "ideaSources", limit, usage });
    }
    const accepted = [];
    const rejected = [];
    for (const outline of outlines) {
      if (usage + accepted.length >= limit) {
        rejected.push({ url: outline.url, message: `소스 한도 ${limit}개를 넘습니다.` });
        continue;
      }
      const source = {
        id: uid(),
        workspaceId,
        sourceType: outline.sourceType,
        url: outline.url,
        title: outline.title,
        isCompetitor: false,
        lastFetchedAt: null,
        fetchStatus: null,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.ideaSources.push(source);
      accepted.push(source);
    }
    return { sources: accepted, rejected, limit, usage: usage + accepted.length };
  });
}

export async function exportWorkspaceOpml(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return exportOpml(data.ideaSources.filter((source) => source.workspaceId === workspaceId));
  });
}

export async function listIdeaItems(repo: Repository, userId: string, workspaceId: string, sourceId?: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.ideaItems.filter((item) => item.workspaceId === workspaceId && (!sourceId || item.sourceId === sourceId));
  });
}

export async function recycleIdeaItem(repo: Repository, userId: string, itemId: string, personaId?: string | null) {
  return repo.transaction((data) => {
    const item = data.ideaItems.find((row) => row.id === itemId);
    if (!item) throw new ApiError(404, "NOT_FOUND", "수집 글을 찾을 수 없습니다.");
    requireWriter(data, userId, item.workspaceId);
    const idea: IdeaRecord = {
      id: uid(),
      workspaceId: item.workspaceId,
      origin: "idea_feed",
      inputType: "link",
      inputRef: { itemId: item.id, url: item.url },
      title: item.title,
      summary: item.body,
      angle: "피드 재활용",
      status: "new",
      draftId: null,
      createdBy: userId,
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.ideas.push(idea);
    const draft = pushDraft(data, {
      workspaceId: item.workspaceId,
      userId,
      personaId: personaId ?? null,
      sourceType: "link",
      sourceLabel: item.title,
      body: `${item.title}\n\n${item.body}\n\n${item.url}`.trim(),
      credits: 0,
      ideaId: idea.id,
    });
    idea.status = "used";
    idea.draftId = draft.id;
    return { idea, draftId: draft.id, creditsCharged: 0 };
  });
}

function rulesOf(record: BrandRuleRecord | undefined): BrandRuleSet {
  if (!record) return EMPTY_BRAND_RULES;
  return {
    properNouns: record.properNouns,
    forbiddenWords: record.forbiddenWords,
    requiredPhrases: record.requiredPhrases,
    claimPatterns: record.claimPatterns,
  };
}

export function effectiveBrandRules(data: AppData, workspaceId: string, accountGroupId?: string | null): BrandRuleSet {
  const base = rulesOf(data.brandRules.find((rule) => rule.workspaceId === workspaceId && !rule.accountGroupId));
  if (!accountGroupId) return base;
  const override = data.brandRules.find((rule) => rule.workspaceId === workspaceId && rule.accountGroupId === accountGroupId);
  return mergeBrandRules(base, override ? rulesOf(override) : null);
}

export async function getBrandRules(repo: Repository, userId: string, workspaceId: string, accountGroupId?: string | null) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const scoped = data.brandRules.find((rule) => rule.workspaceId === workspaceId && (rule.accountGroupId ?? null) === (accountGroupId ?? null));
    return { rule: scoped ?? null, effective: effectiveBrandRules(data, workspaceId, accountGroupId) };
  });
}

export async function saveBrandRules(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; accountGroupId?: string | null; rules: BrandRuleSet },
) {
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    if (input.accountGroupId) {
      const group = data.accountGroups.find((item) => item.id === input.accountGroupId && item.workspaceId === input.workspaceId);
      if (!group) throw new ApiError(404, "NOT_FOUND", "계정 그룹을 찾을 수 없습니다.");
    }
    const existing = data.brandRules.find((rule) => rule.workspaceId === input.workspaceId && (rule.accountGroupId ?? null) === (input.accountGroupId ?? null));
    if (existing) {
      existing.properNouns = input.rules.properNouns;
      existing.forbiddenWords = input.rules.forbiddenWords;
      existing.requiredPhrases = input.rules.requiredPhrases;
      existing.claimPatterns = input.rules.claimPatterns;
      existing.updatedAt = iso();
      return existing;
    }
    const created: BrandRuleRecord = {
      id: uid(),
      workspaceId: input.workspaceId,
      accountGroupId: input.accountGroupId ?? null,
      ...input.rules,
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.brandRules.push(created);
    return created;
  });
}

export async function runCheck(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; text: string; accountGroupId?: string | null; kind: "spelling" | "claims"; recheck?: boolean },
) {
  const cost = input.kind === "spelling" || input.recheck ? 2 : 0;
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const rules = effectiveBrandRules(data, input.workspaceId, input.accountGroupId);
    let ledgerIds: string[] = [];
    if (cost > 0) {
      ledgerIds = applyCharge(data, {
        organizationId: workspace.organizationId,
        workspaceId: input.workspaceId,
        userId,
        action: input.kind === "spelling" ? "spelling_check" : "claim_recheck",
        cost,
        refType: "check",
      }).map((row) => row.id);
    }
    return { rules, ledgerIds };
  });
  try {
    if (input.text.includes("[[fail]]")) throw new Error("검사를 끝내지 못했습니다.");
    const issues = checkCopy(input.text, prepared.rules, {
      spelling: input.kind === "spelling",
      claims: input.kind === "claims",
    });
    return { issues, highlight: highlightMarkup(input.text, issues), creditsCharged: cost, refunded: false };
  } catch (error) {
    if (prepared.ledgerIds.length) await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof Error ? error.message : "검사에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function saveProduct(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; name: string; price?: string; purchaseUrl?: string; ingredients?: string; allowedClaims?: string[]; purchaseLinkPosition?: "first_comment" | "body" },
) {
  if (!input.name.trim()) throw new ApiError(422, "VALIDATION_ERROR", "제품 이름이 필요합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const count = data.products.filter((product) => product.workspaceId === input.workspaceId).length;
    if (count >= 100) throw new ApiError(422, "VALIDATION_ERROR", "제품은 워크스페이스당 100개까지입니다.");
    const product = {
      id: uid(),
      workspaceId: input.workspaceId,
      name: input.name.trim(),
      price: input.price ?? "",
      purchaseUrl: input.purchaseUrl ?? "",
      ingredients: input.ingredients ?? "",
      allowedClaims: input.allowedClaims ?? [],
      purchaseLinkPosition: input.purchaseLinkPosition ?? "body",
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.products.push(product);
    return product;
  });
}

export async function learnPersona(
  repo: Repository,
  userId: string,
  personaId: string,
  input: { samples?: { before: string; after: string }[]; likes?: string[] },
) {
  return repo.transaction((data) => {
    const persona = data.personas.find((item) => item.id === personaId);
    if (!persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    requireWriter(data, userId, persona.workspaceId);
    const edits = learnRepeatedEdits(input.samples ?? []);
    persona.learnedEdits = edits.length ? edits : persona.learnedEdits ?? [];
    persona.learnedLikes = mergeLikes(persona.learnedLikes ?? [], input.likes ?? []);
    persona.wordingSuggestions = (persona.learnedEdits ?? []).flatMap((line) => {
      const match = /^(.*) → (.*)$/.exec(line);
      return match?.[1] && match[2] ? [{ from: match[1], to: match[2] }] : [];
    });
    persona.updatedAt = iso();
    return {
      learnedEdits: persona.learnedEdits ?? [],
      learnedLikes: persona.learnedLikes ?? [],
      wordingSuggestions: persona.wordingSuggestions ?? [],
    };
  });
}

function shapeBody(body: string, length: "short" | "persona" | "full" | undefined): string {
  if (length === "short") return body.split("\n").filter(Boolean).slice(0, 2).join("\n");
  if (length === "full") return `${body}\n\n조금 더 풀어 쓰면, 독자가 오늘 바로 써먹을 장면까지 남깁니다.`;
  return body;
}

function mockBody(input: {
  source: string;
  platform: Platform | null;
  language: string;
  persona: PersonaRecord | null;
  instructions?: string;
  length?: "short" | "persona" | "full";
}): string {
  if (input.source.includes("[[fail]]")) throw new Error("모의 모델이 초안 생성을 거절했습니다.");
  const hook = input.persona?.hookStyle || "한 줄로 핵심부터";
  const channel = input.platform ? `${input.platform}에 맞춘 문장` : "공통 초안";
  const language = input.language === "ko" ? "한국어" : input.language;
  return shapeBody([`${hook}.`, `${channel} · ${language}`, input.source.replace(/\s+/g, " ").slice(0, 180), input.instructions ? `이번 지시: ${input.instructions}` : ""].filter(Boolean).join("\n"), input.length);
}

export async function generateExtendedDraft(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    sourceType?: "link" | "text" | "file";
    source: string;
    personaId?: string | null;
    channels?: Platform[];
    length?: "short" | "persona" | "full";
    instructions?: string;
    requiredPhrases?: string[];
    productIds?: string[];
    languages?: string[];
    fileCount?: number;
    ocr?: boolean;
    action?: "generate" | "regenerate" | "remix" | "recycle";
    accountGroupId?: string | null;
  },
) {
  const sourceType = input.sourceType ?? "text";
  const channels = input.channels?.length ? input.channels : [null];
  const languages = input.languages?.length ? input.languages : ["ko"];
  const cost = quoteWriting({
    sourceType,
    channels: input.channels?.length ?? 1,
    fileCount: input.fileCount ?? 1,
    languages: languages.length,
    ocr: input.ocr,
    action: input.action ?? "generate",
  });
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const persona = input.personaId ? data.personas.find((item) => item.id === input.personaId && item.workspaceId === input.workspaceId) : null;
    if (input.personaId && !persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    if ((input.productIds?.length ?? 0) > 5) throw new ApiError(422, "VALIDATION_ERROR", "제품은 한 번에 5개까지 넣을 수 있습니다.");
    const products = (input.productIds ?? []).map((id) => {
      const product = data.products.find((item) => item.id === id && item.workspaceId === input.workspaceId);
      if (!product) throw new ApiError(404, "NOT_FOUND", "제품을 찾을 수 없습니다.");
      return product;
    });
    const ledgerIds = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: input.action && input.action !== "generate" ? `draft_${input.action}` : sourceType === "link" ? "draft_from_link" : sourceType === "file" ? "draft_from_file" : "draft_from_text",
      cost,
      refType: "draft",
    }).map((row) => row.id);
    return {
      ledgerIds,
      persona: persona ?? null,
      products,
      rules: effectiveBrandRules(data, input.workspaceId, input.accountGroupId),
      tone: data.localizations.find((item) => item.workspaceId === input.workspaceId && item.language === languages[0])?.toneGuideline ?? "",
      locales: data.localizations.filter((item) => item.workspaceId === input.workspaceId),
    };
  });
  try {
    const variants: { platform: Platform | null; language: string; body: string }[] = [];
    for (const platform of channels) {
      for (const language of languages) {
        let body = mockBody({
          source: input.source,
          platform,
          language,
          persona: prepared.persona,
          instructions: [input.instructions, prepared.tone].filter(Boolean).join("\n"),
          length: input.length,
        });
        body = applyLearnedEdits(body, prepared.persona?.learnedEdits ?? [], input.instructions ?? "");
        if (prepared.persona?.learnedLikes?.length && !(input.instructions ?? "").trim()) {
          body = `${body}\n좋았던 점: ${prepared.persona.learnedLikes[0]}`;
        }
        for (const phrase of input.requiredPhrases ?? []) {
          if (phrase && !body.includes(phrase)) body = `${body}\n${phrase}`;
        }
        if (prepared.products.length) {
          body = `${body}\n제품: ${prepared.products.map((product) => product.name).join(", ")}`;
        }
        const locale =
          prepared.locales.find((item) => item.language === language && item.accountGroupId === (input.accountGroupId ?? null)) ??
          prepared.locales.find((item) => item.language === language && !item.accountGroupId);
        body = applyLocalization(body, locale);
        if (detectAffiliate(input.source) || detectAffiliate(body)) {
          body = ensureAffiliateDisclosure(`${body}\n${input.source}`, prepared.persona?.affiliateMode ?? "standard");
        }
        variants.push({ platform, language, body });
      }
    }
    const issues = checkCopy(variants[0]?.body ?? "", prepared.rules, { claims: true });
    const draft = await repo.transaction((data) => {
      const created = pushDraft(data, {
        workspaceId: input.workspaceId,
        userId,
        personaId: prepared.persona?.id ?? null,
        sourceType,
        sourceLabel: sourceType === "link" ? input.source.slice(0, 80) : input.action ?? "확장 초안",
        body: variants[0]?.body ?? "",
        credits: cost,
        instructions: input.instructions,
        ledgerIds: prepared.ledgerIds,
        lengthMode: input.length,
        requiredPhrases: input.requiredPhrases,
        productIds: input.productIds,
        platform: variants[0]?.platform ?? null,
        language: variants[0]?.language ?? "ko",
        claimCheck: { issues },
      });
      for (const variant of variants.slice(1)) {
        data.draftVariants.push({ id: uid(), draftId: created.id, platform: variant.platform, language: variant.language, body: variant.body });
      }
      for (const row of data.creditLedger) {
        if (prepared.ledgerIds.includes(row.id)) row.refId = created.id;
      }
      return created;
    });
    return { draftId: draft.id, boardStage: draft.boardStage, variants, claimCheck: { issues }, creditsCharged: cost, refunded: false };
  } catch (error) {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof Error ? error.message : "초안 생성에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function remixBest(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; postIds: string[]; personaId?: string | null; topic?: string },
) {
  if (input.postIds.length < 1 || input.postIds.length > 5) {
    throw new ApiError(422, "VALIDATION_ERROR", "베스트 리믹스는 게시물 1개에서 5개까지 고릅니다.");
  }
  const source = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const posts = input.postIds.map((id) => data.posts.find((post) => post.id === id && post.workspaceId === input.workspaceId));
    if (posts.some((post) => !post)) throw new ApiError(404, "NOT_FOUND", "리믹스할 게시물을 찾을 수 없습니다.");
    return posts.map((post) => post?.body ?? "").join("\n");
  });
  return generateExtendedDraft(repo, userId, {
    workspaceId: input.workspaceId,
    sourceType: "text",
    source: input.topic ? `${input.topic}\n${source}` : source,
    personaId: input.personaId,
    action: "remix",
  });
}

export async function regenerateDraft(repo: Repository, userId: string, draftId: string, instructions?: string) {
  const current = await repo.transaction((data) => {
    const draft = data.drafts.find((item) => item.id === draftId);
    if (!draft) throw new ApiError(404, "NOT_FOUND", "초안을 찾을 수 없습니다.");
    requireWriter(data, userId, draft.workspaceId);
    const body = data.draftVariants.find((variant) => variant.draftId === draft.id)?.body ?? "";
    return { workspaceId: draft.workspaceId, personaId: draft.personaId, body, sourceType: draft.sourceType };
  });
  return generateExtendedDraft(repo, userId, {
    workspaceId: current.workspaceId,
    sourceType: current.sourceType,
    source: current.body,
    personaId: current.personaId,
    instructions,
    action: "regenerate",
  });
}

export async function recyclePost(repo: Repository, userId: string, input: { workspaceId: string; postId: string; personaId?: string | null }) {
  const body = await repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === input.postId && item.workspaceId === input.workspaceId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "재활용할 게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, input.workspaceId);
    return post.body;
  });
  return generateExtendedDraft(repo, userId, {
    workspaceId: input.workspaceId,
    sourceType: "text",
    source: body,
    personaId: input.personaId,
    action: "recycle",
  });
}

export type { TextViolation };
