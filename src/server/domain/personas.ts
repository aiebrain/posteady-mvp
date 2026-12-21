import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import type { Repository } from "@/server/repository";
import type { PersonaRecord, PersonaSlot } from "@/server/repository/types";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge, applyRefund, CREDIT_COSTS } from "@/server/domain/credits";

function iso(): string {
  return new Date().toISOString();
}

function slotsFor(dataPersonas: PersonaRecord[], workspaceId: string, accountId: string | null) {
  return dataPersonas.filter((persona) => persona.workspaceId === workspaceId && (persona.socialAccountId ?? null) === accountId);
}

export function toPublicPersona(persona: PersonaRecord) {
  return {
    ...persona,
    insufficientSample: persona.status === "insufficient_sample" || (persona.sampleCount > 0 && persona.sampleCount < 5),
  };
}

export async function listPersonas(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.personas.filter((persona) => persona.workspaceId === workspaceId).map(toPublicPersona);
  });
}

export async function analyzePersona(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    method: "own" | "brand_description";
    accountId?: string | null;
    slot: PersonaSlot;
    name?: string;
    brandText?: string;
  },
) {
  if (input.slot !== "A" && input.slot !== "B") {
    throw new ApiError(422, "VALIDATION_ERROR", "슬롯은 A 또는 B만 사용할 수 있습니다.");
  }
  const prepared = await repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const workspace = workspaceOrThrow(data, input.workspaceId);
    const accountId = input.method === "own" ? input.accountId ?? null : input.accountId ?? null;
    if (input.method === "own" && !accountId) {
      throw new ApiError(422, "VALIDATION_ERROR", "분석할 계정을 선택해 주세요.");
    }
    const account = accountId ? data.socialAccounts.find((item) => item.id === accountId && item.workspaceId === input.workspaceId) : undefined;
    if (input.method === "own" && !account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    if (input.method === "own" && account && account.samplePostCount <= 0) {
      throw new ApiError(422, "VALIDATION_ERROR", "게시물이 없어 분석할 수 없습니다.");
    }
    const brandText = input.brandText?.trim() ?? "";
    if (input.method === "brand_description" && brandText.length < 10) {
      throw new ApiError(422, "VALIDATION_ERROR", "브랜드 설명을 10자 이상 입력해 주세요.");
    }
    const existing = slotsFor(data.personas, input.workspaceId, input.method === "own" ? accountId : accountId);
    if (existing.length >= 2) {
      throw new ApiError(409, "CONFLICT", "계정당 페르소나는 A/B 최대 2개입니다.");
    }
    if (existing.some((persona) => persona.slot === input.slot)) {
      throw new ApiError(409, "CONFLICT", `${input.slot} 슬롯에는 이미 페르소나가 있습니다.`);
    }
    const rows = applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId,
      action: "persona_analyze",
      cost: CREDIT_COSTS.persona_analyze,
      refType: "persona",
      refId: null,
    });
    return {
      ledgerIds: rows.map((row) => row.id),
      sampleCount: account?.samplePostCount ?? 0,
      accountName: account?.displayName || account?.username || "브랜드",
      brandText,
      accountId: input.method === "own" ? accountId : accountId,
    };
  });

  try {
    if (input.brandText?.includes("[[fail]]") || input.name?.includes("[[fail]]")) {
      throw new Error("페르소나 분석에 실패했습니다.");
    }
    const persona = await repo.transaction((data) => {
      const sampleCount = input.method === "own" ? prepared.sampleCount : 0;
      const status = input.method === "own" && sampleCount < 5 ? "insufficient_sample" : "ready";
      const source = input.method === "brand_description" ? prepared.brandText : prepared.accountName;
      const created: PersonaRecord = {
        id: uid(),
        workspaceId: input.workspaceId,
        socialAccountId: input.method === "own" ? prepared.accountId : input.accountId ?? null,
        slot: input.slot,
        name: input.name?.trim() || `${prepared.accountName} ${input.slot}`,
        sourceMethod: input.method,
        concept: input.method === "brand_description" ? source.slice(0, 80) : `${prepared.accountName}의 기존 글에서 읽은 콘셉트`,
        targetAudience: "이미 관심을 가진 독자",
        hookStyle: "첫 문장에서 결론",
        sentenceStyle: "짧은 문장과 구체적인 예시",
        ctaPattern: "저장하거나 댓글로 경험을 남기라는 부탁",
        coreTopics: input.method === "brand_description" ? [source.slice(0, 24)] : ["브랜드 이야기", "현장의 디테일"],
        extraInstructions: "",
        sampleCount,
        status,
        createdAt: iso(),
        updatedAt: iso(),
      };
      data.personas.push(created);
      for (const row of data.creditLedger) {
        if (prepared.ledgerIds.includes(row.id)) row.refId = created.id;
      }
      return toPublicPersona(created);
    });
    return { persona, creditsCharged: CREDIT_COSTS.persona_analyze, refunded: false };
  } catch (error) {
    await repo.transaction((data) => applyRefund(data, prepared.ledgerIds));
    const message = error instanceof Error ? error.message : "페르소나 분석에 실패했습니다.";
    throw new ApiError(502, "GENERATION_FAILED", `${message} 크레딧은 자동으로 돌려드렸습니다.`);
  }
}

export async function updatePersona(
  repo: Repository,
  userId: string,
  personaId: string,
  patch: Partial<Pick<PersonaRecord, "name" | "concept" | "targetAudience" | "hookStyle" | "sentenceStyle" | "ctaPattern" | "extraInstructions" | "coreTopics">>,
) {
  return repo.transaction((data) => {
    const persona = data.personas.find((item) => item.id === personaId);
    if (!persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    requireWriter(data, userId, persona.workspaceId);
    if (patch.name !== undefined) persona.name = patch.name.trim() || persona.name;
    if (patch.concept !== undefined) persona.concept = patch.concept;
    if (patch.targetAudience !== undefined) persona.targetAudience = patch.targetAudience;
    if (patch.hookStyle !== undefined) persona.hookStyle = patch.hookStyle;
    if (patch.sentenceStyle !== undefined) persona.sentenceStyle = patch.sentenceStyle;
    if (patch.ctaPattern !== undefined) persona.ctaPattern = patch.ctaPattern;
    if (patch.extraInstructions !== undefined) persona.extraInstructions = patch.extraInstructions;
    if (patch.coreTopics) persona.coreTopics = patch.coreTopics.map((topic) => topic.trim()).filter(Boolean).slice(0, 8);
    persona.updatedAt = iso();
    return toPublicPersona(persona);
  });
}

export async function deletePersona(repo: Repository, userId: string, personaId: string) {
  return repo.transaction((data) => {
    const persona = data.personas.find((item) => item.id === personaId);
    if (!persona) throw new ApiError(404, "NOT_FOUND", "페르소나를 찾을 수 없습니다.");
    requireWriter(data, userId, persona.workspaceId);
    data.personas = data.personas.filter((item) => item.id !== personaId);
    for (const draft of data.drafts) {
      if (draft.personaId === personaId) draft.personaId = null;
    }
    return { deleted: true };
  });
}
