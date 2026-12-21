import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import type { Repository } from "@/server/repository";
import type { DraftRecord } from "@/server/repository/types";
import { generateDraftText } from "@/server/ai/generate";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge, applyRefund, CREDIT_COSTS } from "@/server/domain/credits";

function iso(): string {
  return new Date().toISOString();
}

const COSTS = {
  link: CREDIT_COSTS.draft_from_link,
  text: CREDIT_COSTS.draft_from_text,
  file: CREDIT_COSTS.draft_from_file,
} as const;

export function toPublicDraft(draft: DraftRecord, body: string) {
  return {
    id: draft.id,
    workspaceId: draft.workspaceId,
    personaId: draft.personaId,
    boardStage: draft.boardStage,
    sourceType: draft.sourceType,
    sourceLabel: draft.sourceLabel,
    instructions: draft.instructions,
    version: draft.version,
    creditsCharged: draft.creditsCharged,
    body,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}

export async function listDrafts(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.drafts
      .filter((draft) => draft.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((draft) => toPublicDraft(draft, data.draftVariants.find((variant) => variant.draftId === draft.id)?.body ?? ""));
  });
}

export async function generateDraft(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    sourceType: "link" | "text" | "file";
    source: string;
    personaId?: string | null;
    instructions?: string;
    fileName?: string;
  },
) {
  const source = input.source.trim();
  if (!source) throw new ApiError(422, "VALIDATION_ERROR", "초안을 만들 자료가 비어 있습니다.");
  if (input.sourceType === "link" && !/^https?:\/\//i.test(source)) {
    throw new ApiError(422, "VALIDATION_ERROR", "링크는 http(s) URL이어야 합니다.");
  }
  if (source.length > 20000) throw new ApiError(422, "VALIDATION_ERROR", "자료는 20,000자까지 입력할 수 있습니다.");

  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const persona = input.personaId ? data.personas.find((item) => item.id === input.personaId && item.workspaceId === input.workspaceId) : null;
    if (input.personaId && !persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    const cost = COSTS[input.sourceType];
    const rows = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: input.sourceType === "link" ? "draft_from_link" : input.sourceType === "text" ? "draft_from_text" : "draft_from_file",
      cost,
      refType: "draft",
      refId: null,
    });
    return { ledgerIds: rows.map((row) => row.id), cost, persona };
  });

  try {
    const body = await generateDraftText({
      sourceType: input.sourceType,
      source,
      instructions: input.instructions,
      persona: prepared.persona ?? null,
    });
    const draft = await repo.transaction((data) => {
      const created: DraftRecord = {
        id: uid(),
        workspaceId: input.workspaceId,
        personaId: prepared.persona?.id ?? null,
        boardStage: "draft",
        sourceType: input.sourceType,
        sourceLabel: input.sourceType === "file" ? input.fileName || "파일" : input.sourceType === "link" ? source : "텍스트",
        instructions: input.instructions?.trim() ?? "",
        version: 1,
        creditsCharged: prepared.cost,
        createdBy: userId,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.drafts.push(created);
      data.draftVariants.push({
        id: uid(),
        draftId: created.id,
        platform: null,
        language: "ko",
        body,
      });
      for (const row of data.creditLedger) {
        if (prepared.ledgerIds.includes(row.id)) row.refId = created.id;
      }
      return toPublicDraft(created, body);
    });
    return { draft, creditsCharged: prepared.cost, refunded: false };
  } catch (error) {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof ApiError ? error.message : "초안 생성에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 사용한 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function updateDraft(
  repo: Repository,
  userId: string,
  draftId: string,
  input: { body: string; version: number },
) {
  return repo.transaction((data) => {
    const draft = data.drafts.find((item) => item.id === draftId);
    if (!draft) throw new ApiError(404, "NOT_FOUND", "초안을 찾을 수 없습니다.");
    requireWriter(data, userId, draft.workspaceId);
    if (draft.version !== input.version) {
      throw new ApiError(409, "CONFLICT", "다른 사람이 먼저 초안을 수정했습니다. 최신 내용을 다시 불러와 주세요.");
    }
    const variant = data.draftVariants.find((item) => item.draftId === draft.id);
    if (!variant) throw new ApiError(404, "NOT_FOUND", "초안 본문을 찾을 수 없습니다.");
    variant.body = input.body;
    draft.version += 1;
    draft.updatedAt = iso();
    return toPublicDraft(draft, variant.body);
  });
}
