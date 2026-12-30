import { ApiError } from "@/lib/errors";
import { assertSafeStorageKey, safeFileName, validateMediaBytes } from "@/lib/media-bytes";
import { validateMediaUpload } from "@/lib/media-limits";
import { putBlob } from "@/server/blobs";
import { uid } from "@/lib/ids";
import { xPostCreditCost } from "@/lib/limits";
import {
  assertBulkRowCount,
  assertLongformLimits,
  assertThreadCount,
  buildOccurrenceDates,
  BULK_MAX_ROWS,
  CAROUSEL_CREDIT,
  CAROUSEL_RATIOS,
  FIRST_COMMENT_PLATFORMS,
  isCarouselRatio,
  longformAnalysisCredits,
  mapBulkTable,
  parseCsv,
  reminderDates,
  REMINDER_OFFSETS,
  renderCreditCost,
  resolveShareTarget,
  simplePdf,
  slideSvg,
  suggestClips,
  threadCanResume,
  unzipStore,
  videoContentHash,
  zipStore,
  type BulkRow,
  type CarouselRatio,
} from "@/lib/phase2/rules";
import type { Platform } from "@/lib/platforms";
import { transition } from "@/lib/publish-state";
import { zonedLocalToUtc, zonedParts } from "@/lib/time";
import type { Repository } from "@/server/repository";
import type { AppData, PostRecord, PostSegmentRecord, SocialAccountRecord } from "@/server/repository/types";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge, applyRefund } from "@/server/domain/credits";
import { generateExtendedDraft } from "@/server/domain/phase2-content";
import { renderReelMp4 } from "@/server/media/render-mp4";
import { getPublisher, PlatformPublishError } from "@/server/publish/adapters";
import { recordPublishNotice } from "@/server/notify/mail";
import { assertDownloadAllowed } from "@/server/domain/phase3";

function iso(date = new Date()): string {
  return date.toISOString();
}

function weekdayOf(date: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[name] ?? date.getUTCDay();
}

export async function savePostingSlots(
  repo: Repository,
  userId: string,
  input: { accountId: string; slots: { weekday: number; localTime: string }[]; groupId?: string | null },
) {
  for (const slot of input.slots) {
    if (!Number.isInteger(slot.weekday) || slot.weekday < 0 || slot.weekday > 6) {
      throw new ApiError(422, "VALIDATION_ERROR", "요일은 0(일)부터 6(토)까지입니다.");
    }
    if (!/^\d{2}:\d{2}$/.test(slot.localTime)) throw new ApiError(422, "VALIDATION_ERROR", "시간은 HH:mm 형식이어야 합니다.");
  }
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === input.accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireWriter(data, userId, account.workspaceId);
    const targets = input.groupId
      ? data.socialAccounts.filter((item) => item.workspaceId === account.workspaceId && item.accountGroupId === input.groupId)
      : [account];
    if (input.groupId && targets.length === 0) throw new ApiError(404, "NOT_FOUND", "그룹에 계정이 없습니다.");
    for (const target of targets) {
      data.postingSlots = data.postingSlots.filter((slot) => slot.socialAccountId !== target.id);
      for (const slot of input.slots) {
        data.postingSlots.push({
          id: uid(),
          socialAccountId: target.id,
          weekday: slot.weekday,
          localTime: slot.localTime,
          createdAt: iso(),
          updatedAt: iso(),
        });
      }
    }
    return data.postingSlots.filter((slot) => slot.socialAccountId === account.id);
  });
}

export async function listPostingSlots(repo: Repository, userId: string, accountId: string) {
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireMembership(data, userId, account.workspaceId);
    return data.postingSlots.filter((slot) => slot.socialAccountId === accountId);
  });
}

export function findNextOpenSlot(data: AppData, accountId: string, now = new Date()): string {
  const account = data.socialAccounts.find((item) => item.id === accountId);
  if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
  const workspace = workspaceOrThrow(data, account.workspaceId);
  const slots = data.postingSlots
    .filter((slot) => slot.socialAccountId === accountId)
    .sort((a, b) => a.weekday - b.weekday || a.localTime.localeCompare(b.localTime));
  if (slots.length === 0) throw new ApiError(422, "VALIDATION_ERROR", "발행 시간표가 비어 있습니다.");
  const taken = new Set(
    data.posts
      .filter((post) => post.socialAccountId === accountId && post.scheduledAt && post.status !== "canceled")
      .map((post) => new Date(post.scheduledAt as string).toISOString()),
  );
  for (let day = 0; day < 21; day += 1) {
    const probe = new Date(now.getTime() + day * 24 * 60 * 60 * 1000);
    const parts = zonedParts(probe, workspace.timezone);
    const date = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
    const weekday = weekdayOf(probe, workspace.timezone);
    for (const slot of slots.filter((item) => item.weekday === weekday)) {
      const when = zonedLocalToUtc(`${date}T${slot.localTime}`, workspace.timezone);
      if (when.getTime() < now.getTime() + 2 * 60 * 1000) continue;
      if (taken.has(when.toISOString())) continue;
      return when.toISOString();
    }
  }
  throw new ApiError(422, "VALIDATION_ERROR", "앞으로 3주 안에 빈 시간이 없습니다.");
}

export async function nextOpenSlot(repo: Repository, userId: string, accountId: string, now = new Date()) {
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireMembership(data, userId, account.workspaceId);
    return { scheduledAt: findNextOpenSlot(data, accountId, now) };
  });
}

function sheetToTable(bytes: Buffer, fileName: string): string[][] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    const files = unzipStore(bytes);
    const shared = files.find((file) => file.name.endsWith("sharedStrings.xml"))?.data.toString("utf8") ?? "";
    const strings = [...shared.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => match[1] ?? "");
    const sheet = files.find((file) => /sheet1\.xml$/.test(file.name))?.data.toString("utf8");
    if (!sheet) throw new ApiError(422, "VALIDATION_ERROR", "엑셀 첫 시트를 읽지 못했습니다.");
    const rows = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)];
    return rows.map((row) =>
      [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map((cell) => {
        const ref = /t="s"/.test(cell[1] ?? "");
        const value = /<v>([\s\S]*?)<\/v>/.exec(cell[2] ?? "")?.[1] ?? "";
        return ref ? strings[Number(value)] ?? "" : value;
      }),
    );
  }
  return parseCsv(bytes.toString("utf8"));
}

export async function importBulk(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; fileName: string; csv: string; bytes?: Buffer; now?: Date },
) {
  const table = sheetToTable(input.bytes ?? Buffer.from(input.csv), input.fileName);
  const mapped = mapBulkTable(table);
  if (mapped.headerError) throw new ApiError(422, "VALIDATION_ERROR", mapped.headerError);
  assertBulkRowCount(mapped.rows.length);
  const now = input.now ?? new Date();
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const errors: { row: number; field: string; message: string }[] = [];
    const valid: { row: BulkRow; account: SocialAccountRecord; when: string }[] = [];
    for (const row of mapped.rows) {
      const account = data.socialAccounts.find(
        (item) =>
          item.workspaceId === input.workspaceId &&
          (item.id === row.account || item.username === row.account || item.displayName === row.account),
      );
      if (!account) errors.push({ row: row.row, field: "계정", message: "워크스페이스에서 계정을 찾지 못했습니다." });
      if (!row.body.trim()) errors.push({ row: row.row, field: "본문", message: "본문이 비어 있습니다." });
      let when = "";
      if (row.scheduledAt) {
        const parsed = new Date(row.scheduledAt);
        if (Number.isNaN(parsed.getTime())) errors.push({ row: row.row, field: "예약 시각", message: "예약 시각을 해석할 수 없습니다." });
        else if (parsed.getTime() < now.getTime() + 2 * 60 * 1000) errors.push({ row: row.row, field: "예약 시각", message: "예약 시각은 2분 이후여야 합니다." });
        else when = parsed.toISOString();
      }
      const allowed = ["feed", "reel", "story", "short", "video", "document", "carousel", "quote"];
      if (row.postType && !allowed.includes(row.postType)) errors.push({ row: row.row, field: "게시 유형", message: "지원하지 않는 게시 유형입니다." });
      if (account && row.body.trim() && (!row.scheduledAt || when)) valid.push({ row, account, when });
    }
    const badRows = new Set(errors.map((error) => error.row));
    const accepted = valid.filter((item) => !badRows.has(item.row.row));
    const posts = accepted.map((item) => {
      const post: PostRecord = {
        id: uid(),
        workspaceId: input.workspaceId,
        postGroupId: null,
        socialAccountId: item.account.id,
        authorId: userId,
        body: item.row.body,
        mediaIds: item.row.media ? item.row.media.split(/\s+/).filter(Boolean) : [],
        postType: item.row.postType || "feed",
        platformOptions: { visibility: item.row.visibility || null, bulk: true },
        title: item.row.title || null,
        firstComment: item.row.firstComment || null,
        status: item.when ? "scheduled" : "draft",
        scheduledAt: item.when || null,
        scheduleTimezone: workspace.timezone,
        publishedAt: null,
        platformPostId: null,
        platformPostUrl: null,
        failureCode: null,
        failureMessage: null,
        firstCommentStatus: item.row.firstComment && FIRST_COMMENT_PLATFORMS.has(item.account.platform) ? "planned" : null,
        isTemplate: false,
        attempt: 1,
        creditLedgerIds: [],
        version: 1,
        createdAt: iso(now),
        updatedAt: iso(now),
      };
      if (item.when && item.account.platform === "x") {
        const cost = xPostCreditCost(post.body);
        post.creditLedgerIds = applyCharge(data, {
          organizationId: workspace.organizationId,
          workspaceId: input.workspaceId,
          userId,
          action: cost === 20 ? "x_post_link" : "x_post",
          cost,
          refType: "post",
          refId: post.id,
          now,
        }).map((row) => row.id);
      }
      data.posts.push(post);
      return post;
    });
    const record = {
      id: uid(),
      workspaceId: input.workspaceId,
      uploadedBy: userId,
      totalRows: mapped.rows.length,
      validRows: posts.length,
      failedRows: badRows.size,
      rowErrors: errors,
      status: errors.length ? "partial" : "imported",
      createdAt: iso(now),
    };
    data.bulkImports.push(record);
    return { import: record, posts, limit: BULK_MAX_ROWS };
  });
}

export async function createRecurring(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    accountId: string;
    body: string;
    kind?: "recurring" | "event_reminder";
    start?: string;
    unit?: "day" | "week" | "month";
    interval?: number;
    weekdays?: number[];
    count?: number | null;
    until?: string | null;
    eventAt?: string;
    offsets?: string[];
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  const kind = input.kind ?? "recurring";
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const account = data.socialAccounts.find((item) => item.id === input.accountId && item.workspaceId === input.workspaceId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    const workspace = workspaceOrThrow(data, input.workspaceId);
    let dates: Date[] = [];
    if (kind === "event_reminder") {
      if (!input.eventAt) throw new ApiError(422, "VALIDATION_ERROR", "이벤트 시각이 필요합니다.");
      const eventAt = new Date(input.eventAt);
      if (Number.isNaN(eventAt.getTime())) throw new ApiError(422, "VALIDATION_ERROR", "이벤트 시각을 해석할 수 없습니다.");
      dates = reminderDates(eventAt, input.offsets?.length ? input.offsets : [...REMINDER_OFFSETS]);
      if (dates.length > 60) throw new ApiError(422, "VALIDATION_ERROR", "리마인더는 최대 60회까지입니다.");
    } else {
      const start = new Date(input.start ?? new Date(now.getTime() + 10 * 60 * 1000).toISOString());
      if (Number.isNaN(start.getTime()) || start.getTime() < now.getTime() + 2 * 60 * 1000) {
        throw new ApiError(422, "VALIDATION_ERROR", "첫 회차는 지금부터 2분 이후여야 합니다.");
      }
      dates = buildOccurrenceDates({
        start,
        unit: input.unit ?? "week",
        interval: input.interval ?? 1,
        weekdays: input.weekdays ?? [],
        count: input.count,
        until: input.until,
      });
    }
    const series = {
      id: uid(),
      workspaceId: input.workspaceId,
      kind,
      socialAccountId: account.id,
      body: input.body,
      intervalUnit: kind === "recurring" ? input.unit ?? "week" : null,
      intervalN: kind === "recurring" ? input.interval ?? 1 : null,
      weekdays: input.weekdays ?? [],
      eventAt: input.eventAt ?? null,
      reminderOffsets: kind === "event_reminder" ? input.offsets ?? [...REMINDER_OFFSETS] : [],
      endMode: input.until ? "date" as const : "count" as const,
      endCount: dates.length,
      endDate: input.until ?? null,
      status: "active" as const,
      createdBy: userId,
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    data.recurringSeries.push(series);
    const posts = dates.map((date, index) => {
      const post: PostRecord = {
        id: uid(),
        workspaceId: input.workspaceId,
        postGroupId: null,
        socialAccountId: account.id,
        authorId: userId,
        body: input.body,
        mediaIds: [],
        postType: "feed",
        platformOptions: { seriesId: series.id },
        title: null,
        firstComment: null,
        status: "scheduled",
        scheduledAt: date.toISOString(),
        scheduleTimezone: workspace.timezone,
        publishedAt: null,
        platformPostId: null,
        platformPostUrl: null,
        failureCode: null,
        failureMessage: null,
        recurringSeriesId: series.id,
        occurrenceIndex: index + 1,
        isTemplate: false,
        attempt: 1,
        creditLedgerIds: [],
        version: 1,
        createdAt: iso(now),
        updatedAt: iso(now),
      };
      if (account.platform === "x") {
        const cost = xPostCreditCost(input.body);
        post.creditLedgerIds = applyCharge(data, {
          organizationId: workspace.organizationId,
          workspaceId: input.workspaceId,
          userId,
          action: cost === 20 ? "x_post_link" : "x_post",
          cost,
          refType: "post",
          refId: post.id,
          now,
        }).map((row) => row.id);
      }
      data.posts.push(post);
      return post;
    });
    const creditsCharged = posts.reduce((sum, post) => {
      const spent = post.creditLedgerIds.reduce((inner, id) => inner + Math.abs(data.creditLedger.find((row) => row.id === id)?.delta ?? 0), 0);
      return sum + spent;
    }, 0);
    return { series, posts, occurrences: posts.length, creditsCharged };
  });
}

export async function cancelRecurring(repo: Repository, userId: string, seriesId: string) {
  return repo.transaction((data) => {
    const series = data.recurringSeries.find((item) => item.id === seriesId);
    if (!series) throw new ApiError(404, "NOT_FOUND", "반복 예약을 찾을 수 없습니다.");
    requireWriter(data, userId, series.workspaceId);
    series.status = "canceled";
    series.updatedAt = iso();
    let refunded = 0;
    for (const post of data.posts) {
      if (post.recurringSeriesId !== series.id) continue;
      if (post.status === "published" || post.status === "sent_to_inbox" || post.status === "processing") continue;
      if (post.status === "scheduled" || post.status === "queued" || post.status === "draft") {
        if (post.status === "scheduled" || post.status === "queued") post.status = transition(post.status, "cancel");
        else post.status = "canceled";
      }
      if (post.creditLedgerIds.length) {
        refunded += applyRefund(data, post.creditLedgerIds).length;
      }
      post.updatedAt = iso();
    }
    return { seriesId: series.id, status: series.status, refunded };
  });
}

export async function scheduleAutoRepost(
  repo: Repository,
  userId: string,
  input: { postId: string; delayMinutes: number; now?: Date },
) {
  if (!Number.isInteger(input.delayMinutes) || input.delayMinutes < 0 || input.delayMinutes > 30 * 24 * 60) {
    throw new ApiError(422, "VALIDATION_ERROR", "자동 리포스트는 게시 직후부터 30일 이내입니다.");
  }
  const now = input.now ?? new Date();
  return repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === input.postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    const account = data.socialAccounts.find((item) => item.id === post.socialAccountId);
    if (!account || !["threads", "x", "linkedin"].includes(account.platform)) {
      throw new ApiError(422, "VALIDATION_ERROR", "자동 리포스트는 Threads, X, LinkedIn만 지원합니다.");
    }
    const base = post.publishedAt ? new Date(post.publishedAt) : post.scheduledAt ? new Date(post.scheduledAt) : now;
    const row = {
      id: uid(),
      postId: post.id,
      delayMinutes: input.delayMinutes,
      runAt: new Date(base.getTime() + input.delayMinutes * 60 * 1000).toISOString(),
      status: "planned" as const,
      platformRepostId: null,
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    data.autoReposts.push(row);
    return row;
  });
}

export async function runAutoReposts(repo: Repository, now = new Date()) {
  return repo.transaction((data) => {
    const changed = [];
    for (const repost of data.autoReposts) {
      if (repost.status !== "planned" || new Date(repost.runAt).getTime() > now.getTime()) continue;
      const post = data.posts.find((item) => item.id === repost.postId);
      if (!post || post.status === "canceled") {
        repost.status = "canceled";
      } else if (post.body.includes("[[skip-repost]]")) {
        repost.status = "skipped";
      } else if (post.body.includes("[[fail-repost]]")) {
        repost.status = "failed";
      } else {
        repost.status = "reposted";
        repost.platformRepostId = `repost_${post.id.slice(0, 8)}`;
      }
      repost.updatedAt = iso(now);
      changed.push(repost);
    }
    return changed;
  });
}

export async function createCarousel(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; source: string; ratio?: string; templateId?: string | null; structure?: string; language?: string },
) {
  const ratio = input.ratio ?? "4:5";
  if (!isCarouselRatio(ratio)) throw new ApiError(422, "VALIDATION_ERROR", `비율은 ${CAROUSEL_RATIOS.join(", ")} 중 하나여야 합니다.`);
  if (!input.source.trim()) throw new ApiError(422, "VALIDATION_ERROR", "카드뉴스 자료가 비어 있습니다.");
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const ledgerIds = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: "carousel_generate",
      cost: CAROUSEL_CREDIT,
      refType: "carousel",
    }).map((row) => row.id);
    return { ledgerIds };
  });
  try {
    if (input.source.includes("[[fail]]")) throw new Error("카드뉴스를 만들지 못했습니다.");
    const carousel = await repo.transaction((data) => {
      const created = {
        id: uid(),
        workspaceId: input.workspaceId,
        source: { text: input.source },
        designMode: input.templateId ? "template" as const : "ai" as const,
        templateId: input.templateId ?? "posteady-clean",
        ratio: ratio as CarouselRatio,
        structure: input.structure ?? "problem_solution",
        language: input.language ?? "ko",
        status: "ready" as const,
        creditsCharged: CAROUSEL_CREDIT,
        ledgerIds: prepared.ledgerIds,
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.carousels.push(created);
      const lines = input.source.split(/\n+/).map((line) => line.trim()).filter(Boolean);
      const slides = [lines[0] || "표지", ...(lines.slice(1, 4).length ? lines.slice(1, 4) : ["문제", "해결", "다음 행동"])];
      slides.forEach((line, index) => {
        data.carouselSlides.push({
          id: uid(),
          carouselId: created.id,
          position: index + 1,
          canvas: {
            background: index === 0 ? "#10241e" : "#f7f3ea",
            elements: [{ id: uid(), type: "text", text: line.slice(0, 80), x: 8, y: 16, w: 84, h: 24, rotation: 0, fill: index === 0 ? "#f4efe4" : "#1c1915" }],
          },
        });
      });
      for (const row of data.creditLedger) if (prepared.ledgerIds.includes(row.id)) row.refId = created.id;
      return created;
    });
    return { carousel, creditsCharged: CAROUSEL_CREDIT, refunded: false };
  } catch (error) {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof Error ? error.message : "카드뉴스 생성에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function getCarousel(repo: Repository, userId: string, carouselId: string) {
  return repo.transaction((data) => {
    const carousel = data.carousels.find((item) => item.id === carouselId);
    if (!carousel) throw new ApiError(404, "NOT_FOUND", "카드뉴스를 찾을 수 없습니다.");
    requireMembership(data, userId, carousel.workspaceId);
    return { carousel, slides: data.carouselSlides.filter((slide) => slide.carouselId === carousel.id).sort((a, b) => a.position - b.position) };
  });
}

export async function updateCarouselSlide(
  repo: Repository,
  userId: string,
  carouselId: string,
  position: number,
  canvas: { background?: string; elements?: { id: string; type: "text" | "shape" | "image"; text: string; x: number; y: number; w: number; h: number; rotation: number; fill: string }[] },
) {
  return repo.transaction((data) => {
    const carousel = data.carousels.find((item) => item.id === carouselId);
    if (!carousel) throw new ApiError(404, "NOT_FOUND", "카드뉴스를 찾을 수 없습니다.");
    requireWriter(data, userId, carousel.workspaceId);
    const slide = data.carouselSlides.find((item) => item.carouselId === carouselId && item.position === position);
    if (!slide) throw new ApiError(404, "NOT_FOUND", "슬라이드를 찾을 수 없습니다.");
    if (canvas.background) slide.canvas.background = canvas.background;
    if (canvas.elements) slide.canvas.elements = canvas.elements;
    carousel.updatedAt = iso();
    return slide;
  });
}

export async function exportCarousel(repo: Repository, userId: string, carouselId: string) {
  const loaded = await getCarousel(repo, userId, carouselId);
  await repo.transaction((data) => {
    assertDownloadAllowed(data, loaded.carousel.workspaceId, "carousel", carouselId);
  });
  const files: { name: string; data: Buffer }[] = loaded.slides.map((slide) => {
    const text = slide.canvas.elements.find((element) => element.type === "text")?.text ?? "";
    return { name: `slide-${slide.position}.svg`, data: Buffer.from(slideSvg(text, loaded.carousel.structure, loaded.carousel.ratio)) };
  });
  const pdf = simplePdf(loaded.slides.map((slide) => slide.canvas.elements.map((element) => element.text).join(" ")));
  files.push({ name: "carousel.pdf", data: pdf });
  const zip = zipStore(files);
  const zipName = `${carouselId}.zip`;
  await putBlob(`exports/${zipName}`, zip);
  await putBlob(`exports/${carouselId}.pdf`, pdf);
  return { fileName: zipName, zip, pdf, creditsCharged: 0 };
}

export async function sendCarouselToComposer(repo: Repository, userId: string, carouselId: string) {
  return repo.transaction((data) => {
    const carousel = data.carousels.find((item) => item.id === carouselId);
    if (!carousel) throw new ApiError(404, "NOT_FOUND", "카드뉴스를 찾을 수 없습니다.");
    requireWriter(data, userId, carousel.workspaceId);
    const caption = data.carouselSlides
      .filter((slide) => slide.carouselId === carousel.id)
      .sort((a, b) => a.position - b.position)
      .map((slide) => slide.canvas.elements.map((element) => element.text).join(" "))
      .join("\n");
    const draft = {
      id: uid(),
      workspaceId: carousel.workspaceId,
      personaId: null,
      boardStage: "draft" as const,
      sourceType: "text" as const,
      sourceLabel: "카드뉴스",
      instructions: "",
      version: 1,
      creditsCharged: 0,
      createdBy: userId,
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.drafts.push(draft);
    data.draftVariants.push({ id: uid(), draftId: draft.id, platform: null, language: carousel.language, body: caption });
    return { draftId: draft.id, caption };
  });
}

function videoPayload(video: { script: string; scenes: unknown; timeline: unknown; captionStyle: unknown; outputRatio: string }) {
  return { script: video.script, scenes: video.scenes, timeline: video.timeline, captionStyle: video.captionStyle, outputRatio: video.outputRatio };
}

export async function createReel(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; source: string; language?: string; reelType?: string },
) {
  if (!input.source.trim()) throw new ApiError(422, "VALIDATION_ERROR", "릴스 소재가 비어 있습니다.");
  const scriptCost = 10;
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const ledgerIds = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: "reel_script",
      cost: scriptCost,
      refType: "video",
    }).map((row) => row.id);
    return { ledgerIds };
  });
  try {
    if (input.source.includes("[[fail]]")) throw new Error("대본을 만들지 못했습니다.");
    const video = await repo.transaction((data) => {
      const scenes = [
        { id: uid(), text: input.source.slice(0, 80), narration: "첫 2초에 결론을 말합니다.", durationSec: 3 },
        { id: uid(), text: "과정을 한 장면으로", narration: "중간은 짧게 보여 줍니다.", durationSec: 5 },
        { id: uid(), text: "저장해 두세요", narration: "마지막에 행동을 부탁합니다.", durationSec: 4 },
      ];
      const timeline = {
        tracks: [
          { id: uid(), kind: "media" as const, label: "장면", startSec: 0, durationSec: 12 },
          { id: uid(), kind: "voice" as const, label: "내레이션", startSec: 0, durationSec: 12 },
          { id: uid(), kind: "text" as const, label: "자막", startSec: 0, durationSec: 12, text: scenes[0]?.text },
        ],
      };
      const draft = {
        script: scenes.map((scene) => scene.narration).join(" "),
        scenes,
        timeline,
        captionStyle: { preset: "clean" },
        outputRatio: "9:16",
      };
      const created = {
        id: uid(),
        workspaceId: input.workspaceId,
        kind: "reels" as const,
        source: { text: input.source },
        reelType: input.reelType ?? "talking",
        language: input.language ?? "ko",
        ...draft,
        durationSec: 12,
        status: "draft",
        parentVideoId: null,
        contentHash: videoContentHash(draft),
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.videos.push(created);
      for (const row of data.creditLedger) if (prepared.ledgerIds.includes(row.id)) row.refId = created.id;
      return created;
    });
    return { video, creditsCharged: scriptCost, refunded: false };
  } catch (error) {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof Error ? error.message : "릴스를 만들지 못했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function updateVideoTimeline(
  repo: Repository,
  userId: string,
  videoId: string,
  patch: { script?: string; scenes?: { id: string; text: string; narration: string; durationSec: number }[]; timeline?: { tracks: { id: string; kind: "media" | "sfx" | "voice" | "text"; label: string; startSec: number; durationSec: number; text?: string }[] }; captionStyle?: Record<string, unknown> },
) {
  return repo.transaction((data) => {
    const video = data.videos.find((item) => item.id === videoId);
    if (!video) throw new ApiError(404, "NOT_FOUND", "영상을 찾을 수 없습니다.");
    requireWriter(data, userId, video.workspaceId);
    if (patch.script != null) video.script = patch.script;
    if (patch.scenes) video.scenes = patch.scenes;
    if (patch.timeline) video.timeline = patch.timeline;
    if (patch.captionStyle) video.captionStyle = patch.captionStyle;
    video.durationSec = video.scenes.reduce((sum, scene) => sum + scene.durationSec, 0);
    video.contentHash = videoContentHash(videoPayload(video));
    video.updatedAt = iso();
    return video;
  });
}

export async function renderVideo(repo: Repository, userId: string, videoId: string, variant = "mp4") {
  if (!/^[a-z0-9_-]{1,24}$/i.test(variant)) {
    throw new ApiError(422, "VALIDATION_ERROR", "렌더 형식이 올바르지 않습니다.");
  }
  const safeVariant = variant.toLowerCase();
  const quote = await repo.transaction((data) => {
    const video = data.videos.find((item) => item.id === videoId);
    if (!video) throw new ApiError(404, "NOT_FOUND", "영상을 찾을 수 없습니다.");
    requireWriter(data, userId, video.workspaceId);
    const hash = videoContentHash(videoPayload(video));
    video.contentHash = hash;
    const previous = data.videoRenders.find((render) => render.videoId === video.id && render.variant === safeVariant && render.status === "ready");
    const cost = renderCreditCost(video.durationSec, previous?.contentHash ?? null, hash);
    const workspace = workspaceOrThrow(data, video.workspaceId);
    const ledgerIds = cost
      ? applyCharge(data, {
          organizationId: workspace.organizationId,
          workspaceId: video.workspaceId,
          userId,
          action: "video_render",
          cost,
          refType: "video_render",
        }).map((row) => row.id)
      : [];
    return { cost, ledgerIds, hash, workspaceId: video.workspaceId };
  });
  try {
    const rendered = await renderReelMp4();
    const saved = await repo.transaction(async (data) => {
      const video = data.videos.find((item) => item.id === videoId);
      if (!video) throw new ApiError(404, "NOT_FOUND", "영상을 찾을 수 없습니다.");
      const storageKey = assertSafeStorageKey(`renders/${video.id}/${safeVariant}-${quote.hash.slice(0, 8)}.mp4`);
      await putBlob(storageKey, rendered.bytes);
      const record = {
        id: uid(),
        videoId: video.id,
        variant: safeVariant,
        contentHash: quote.hash,
        storageKey,
        bytes: rendered.bytes.length,
        width: rendered.width,
        height: rendered.height,
        status: "ready" as const,
        creditsCharged: quote.cost,
        ledgerIds: quote.ledgerIds,
        createdAt: iso(),
      };
      data.videoRenders.push(record);
      video.status = "ready";
      video.updatedAt = iso();
      for (const row of data.creditLedger) if (quote.ledgerIds.includes(row.id)) row.refId = record.id;
      return { render: record, renderer: rendered.renderer, bytes: rendered.bytes };
    });
    return { ...saved, creditsCharged: quote.cost, refunded: false };
  } catch (error) {
    if (quote.ledgerIds.length) await repo.transaction((data) => applyRefund(data, quote.ledgerIds));
    const message = error instanceof Error ? error.message : "렌더에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function analyzeLongform(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; fileName?: string; sourceUrl?: string; durationSec: number; bytes: number },
) {
  assertLongformLimits(input.durationSec, input.bytes);
  const cost = longformAnalysisCredits(input.durationSec);
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const ledgerIds = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: "longform_analysis",
      cost,
      refType: "long_video",
    }).map((row) => row.id);
    return { ledgerIds };
  });
  try {
    const result = await repo.transaction((data) => {
      const video = {
        id: uid(),
        workspaceId: input.workspaceId,
        sourceUrl: input.sourceUrl ?? null,
        fileName: input.fileName ?? "longform.mp4",
        durationSec: input.durationSec,
        bytes: input.bytes,
        analysisStatus: "ready" as const,
        creditsCharged: cost,
        ledgerIds: prepared.ledgerIds,
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.longVideos.push(video);
      const clips = suggestClips(input.durationSec).map((clip) => {
        const row = { id: uid(), longVideoId: video.id, ...clip, layout: "auto", purpose: "hook", videoId: null };
        data.videoClips.push(row);
        return row;
      });
      for (const row of data.creditLedger) if (prepared.ledgerIds.includes(row.id)) row.refId = video.id;
      return { video, clips, creditsCharged: cost };
    });
    return { ...result, refunded: false };
  } catch {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    throw new ApiError(502, "GENERATION_FAILED", "분석에 실패했습니다. 사용한 크레딧은 자동으로 돌려드렸습니다.");
  }
}

export async function renderClip(repo: Repository, userId: string, clipId: string, layout = "auto") {
  const clip = await repo.transaction((data) => {
    const found = data.videoClips.find((item) => item.id === clipId);
    if (!found) throw new ApiError(404, "NOT_FOUND", "클립을 찾을 수 없습니다.");
    const parent = data.longVideos.find((item) => item.id === found.longVideoId);
    if (!parent) throw new ApiError(404, "NOT_FOUND", "원본 영상을 찾을 수 없습니다.");
    requireWriter(data, userId, parent.workspaceId);
    found.layout = layout;
    return { parent, found };
  });
  const created = await createReel(repo, userId, {
    workspaceId: clip.parent.workspaceId,
    source: `${clip.found.reason} ${clip.found.startSec}-${clip.found.endSec}초`,
    reelType: layout,
  });
  await repo.transaction((data) => {
    const row = data.videoClips.find((item) => item.id === clipId);
    if (row) row.videoId = created.video.id;
  });
  const rendered = await renderVideo(repo, userId, created.video.id);
  return { clipId, videoId: created.video.id, render: rendered.render, creditsCharged: created.creditsCharged + rendered.creditsCharged };
}

export async function saveShare(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    intent?: string | null;
    title?: string | null;
    text?: string | null;
    url?: string | null;
    fileName?: string | null;
    mimeType?: string | null;
    bytes?: number | null;
    body?: Buffer | null;
  },
) {
  const destination = resolveShareTarget(input);
  if (destination === "media") {
    const declared = input.mimeType || "";
    let mimeType = declared.toLowerCase();
    let size = input.bytes ?? 0;
    let durationSec: number | null = null;
    if (input.body && input.body.length > 0) {
      const checked = validateMediaBytes(declared || "application/octet-stream", input.body);
      mimeType = checked.mimeType;
      size = input.body.length;
      durationSec = checked.durationSec;
    } else {
      const problem = validateMediaUpload(declared, size);
      if (problem) throw new ApiError(422, "VALIDATION_ERROR", problem);
    }
    const fileName = safeFileName(input.fileName || "공유 파일");
    const asset = await repo.transaction((data) => {
      requireWriter(data, userId, input.workspaceId);
      const record = {
        id: uid(),
        workspaceId: input.workspaceId,
        folderId: null,
        storageKey: assertSafeStorageKey(`share/${uid()}`),
        fileName,
        mimeType,
        bytes: size,
        width: null,
        height: null,
        durationSec,
        origin: "share" as const,
        uploadStatus: "confirmed" as const,
        uploadUrlExpiresAt: null,
        tags: ["share"],
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.mediaAssets.push(record);
      return record;
    });
    if (input.body && input.body.length > 0) await putBlob(asset.storageKey, input.body);
    return { destination, id: asset.id, creditsCharged: 0 };
  }
  if (destination === "idea") {
    return repo.transaction((data) => {
      requireWriter(data, userId, input.workspaceId);
      const idea = {
        id: uid(),
        workspaceId: input.workspaceId,
        origin: "share" as const,
        inputType: input.url ? "link" as const : "text" as const,
        inputRef: { title: input.title ?? "", url: input.url ?? "" },
        title: input.title?.trim() || input.url || "공유한 소재",
        summary: input.text?.trim() || input.url || "",
        angle: "모바일 공유",
        status: "new" as const,
        draftId: null,
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.ideas.push(idea);
      return { destination, id: idea.id, creditsCharged: 0 };
    });
  }
  const source = [input.title, input.text, input.url].filter(Boolean).join("\n");
  const draft = await generateExtendedDraft(repo, userId, {
    workspaceId: input.workspaceId,
    sourceType: "link",
    source: input.url || source || "https://share.local/draft",
    action: "generate",
  });
  return { destination, id: draft.draftId, creditsCharged: draft.creditsCharged };
}

export async function continueThread(repo: Repository, userId: string, postId: string, now = new Date()) {
  return repo.transaction(async (data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    const segments = data.postSegments.filter((segment) => segment.postId === post.id).sort((a, b) => a.position - b.position);
    if (segments.length === 0) throw new ApiError(422, "VALIDATION_ERROR", "이어서 올릴 타래가 없습니다.");
    if (!threadCanResume(segments.map((segment) => segment.status))) {
      throw new ApiError(409, "CONFLICT", "결과가 불명확한 타래는 자동으로 이어서 올리지 않습니다. 게시 여부를 먼저 확인해 주세요.");
    }
    const account = data.socialAccounts.find((item) => item.id === post.socialAccountId);
    if (!account) throw new ApiError(409, "ACCOUNT_TOKEN_EXPIRED", "계정을 다시 연결해 주세요.");
    for (const segment of segments) {
      if (segment.status === "failed") segment.status = "queued";
    }
    if (post.status === "failed" || post.status === "canceled") {
      post.status = "queued";
      post.failureCode = null;
      post.failureMessage = null;
    }
    await publishSegments(data, post, account, segments, now);
    return { postId: post.id, status: post.status, segments: segments.map((segment) => ({ position: segment.position, status: segment.status })) };
  });
}

export async function publishSegments(
  data: AppData,
  post: PostRecord,
  account: SocialAccountRecord,
  segments: PostSegmentRecord[],
  now: Date,
  job?: { status: string; updatedAt: string; lastError: { code?: string; message: string } | null },
) {
  const publisher = getPublisher(account.platform as Platform);
  if (post.status === "unknown" || post.status === "needs_check") return;
  if (segments.some((segment) => segment.status === "unknown" || segment.status === "needs_check")) return;
  if (post.status === "queued") post.status = transition(post.status, "start");
  for (const segment of segments) {
    if (segment.status === "published") continue;
    if (segment.status === "unknown" || segment.status === "needs_check") return;
    if (segment.status !== "queued") return;
    try {
      const result = await publisher.publish({ post: { ...post, body: segment.body }, account });
      if (result.status === "unknown") {
        segment.status = "unknown";
        if (post.status === "processing") post.status = transition(post.status, "unclear");
        if (post.status === "unknown") post.status = transition(post.status, "mark_check");
        post.failureCode = "UNKNOWN";
        post.failureMessage = "타래가 게시됐는지 확인이 필요합니다.";
        if (job) {
          job.status = "unknown";
          job.lastError = { code: "UNKNOWN", message: post.failureMessage };
          job.updatedAt = iso(now);
        }
        recordPublishNotice(data, {
          workspaceId: post.workspaceId,
          authorId: post.authorId,
          kind: "publish_unknown",
          subject: "게시됐는지 확인이 필요합니다",
          body: post.failureMessage,
          now,
        });
        return;
      }
      segment.status = "published";
      segment.platformPostId = result.platformPostId ?? `${account.platform}_${post.id.slice(0, 6)}_${segment.position}`;
    } catch (error) {
      segment.status = "failed";
      const message = error instanceof PlatformPublishError ? error.message : error instanceof Error ? error.message : "타래 발행에 실패했습니다.";
      if (post.status === "processing") post.status = transition(post.status, "fail");
      post.failureCode = "THREAD_PARTIAL";
      post.failureMessage = `${segment.position}번째 글에서 멈췄습니다. ${message}`;
      if (job) {
        job.status = "failed";
        job.lastError = { code: "THREAD_PARTIAL", message: post.failureMessage ?? message };
        job.updatedAt = iso(now);
      }
      const publishedAny = segments.some((item) => item.status === "published");
      if (!publishedAny && post.creditLedgerIds.length) applyRefund(data, post.creditLedgerIds, now);
      recordPublishNotice(data, {
        workspaceId: post.workspaceId,
        authorId: post.authorId,
        kind: "publish_failed",
        subject: "타래 일부를 올리지 못했습니다",
        body: post.failureMessage,
        now,
      });
      return;
    }
  }
    if (segments.every((segment) => segment.status === "published")) {
    if (post.status === "processing") post.status = transition(post.status, "success");
    post.publishedAt = iso(now);
    post.failureCode = null;
    post.failureMessage = null;
    if (job) {
      job.status = "published";
      job.updatedAt = iso(now);
    }
  }
  post.updatedAt = iso(now);
}

export function attachThread(data: AppData, post: PostRecord, bodies: string[], via: "composer" | "api") {
  const cleaned = bodies.map((body) => body.trim()).filter(Boolean);
  assertThreadCount(cleaned.length, via);
  cleaned.forEach((body, index) => {
    data.postSegments.push({
      postId: post.id,
      position: index + 1,
      body,
      mediaIds: index === 0 ? post.mediaIds : [],
      platformPostId: null,
      status: "queued",
    });
  });
}
