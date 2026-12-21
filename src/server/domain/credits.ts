import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import type { Repository } from "@/server/repository";
import type { AppData, CreditGrantRecord, CreditKind, CreditLedgerRecord } from "@/server/repository/types";

export const CREDIT_COSTS = {
  draft_from_link: 10,
  draft_from_text: 5,
  draft_from_file: 15,
  persona_analyze: 5,
  x_post: 2,
  x_post_link: 20,
} as const;

export type CreditAction = keyof typeof CREDIT_COSTS;

const KIND_RANK: Record<CreditKind, number> = {
  monthly: 0,
  trial: 1,
  refund: 2,
  purchased: 3,
};

export function usableGrants(grants: CreditGrantRecord[], organizationId: string, now = new Date()): CreditGrantRecord[] {
  return grants
    .filter((grant) => {
      if (grant.organizationId !== organizationId || grant.remaining <= 0) return false;
      if (grant.expiresAt && new Date(grant.expiresAt).getTime() <= now.getTime()) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      const kind = KIND_RANK[a.kind] - KIND_RANK[b.kind];
      if (kind !== 0) return kind;
      if (a.expiresAt && b.expiresAt) return a.expiresAt.localeCompare(b.expiresAt);
      if (a.expiresAt) return -1;
      if (b.expiresAt) return 1;
      return a.id.localeCompare(b.id);
    });
}

export function availableCredits(grants: CreditGrantRecord[], organizationId: string, now = new Date()): number {
  return usableGrants(grants, organizationId, now).reduce((sum, grant) => sum + grant.remaining, 0);
}

export function planDeductions(
  grants: CreditGrantRecord[],
  organizationId: string,
  cost: number,
  now = new Date(),
): { grantId: string; take: number }[] {
  if (!Number.isInteger(cost) || cost <= 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "차감할 크레딧이 올바르지 않습니다.");
  }
  const usable = usableGrants(grants, organizationId, now);
  const total = usable.reduce((sum, grant) => sum + grant.remaining, 0);
  if (total < cost) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", "크레딧이 부족합니다.", {
      required: cost,
      available: total,
    });
  }
  let need = cost;
  const plan: { grantId: string; take: number }[] = [];
  for (const grant of usable) {
    if (need === 0) break;
    const take = Math.min(grant.remaining, need);
    plan.push({ grantId: grant.id, take });
    need -= take;
  }
  return plan;
}

export function applyCharge(
  data: AppData,
  input: {
    organizationId: string;
    workspaceId?: string | null;
    userId?: string | null;
    action: string;
    cost: number;
    refType?: string | null;
    refId?: string | null;
    now?: Date;
  },
): CreditLedgerRecord[] {
  const now = input.now ?? new Date();
  const plan = planDeductions(data.creditGrants, input.organizationId, input.cost, now);
  const rows: CreditLedgerRecord[] = [];
  for (const step of plan) {
    const grant = data.creditGrants.find((item) => item.id === step.grantId);
    if (!grant || grant.remaining < step.take) {
      throw new ApiError(402, "INSUFFICIENT_CREDITS", "크레딧이 부족합니다.");
    }
    grant.remaining -= step.take;
    if (grant.remaining < 0) {
      throw new ApiError(500, "INTERNAL", "크레딧 잔액이 음수가 되었습니다.");
    }
    grant.updatedAt = now.toISOString();
    const row: CreditLedgerRecord = {
      id: uid(),
      organizationId: input.organizationId,
      workspaceId: input.workspaceId ?? null,
      userId: input.userId ?? null,
      action: input.action,
      delta: -step.take,
      grantId: grant.id,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      status: "charged",
      createdAt: now.toISOString(),
    };
    data.creditLedger.push(row);
    rows.push(row);
  }
  return rows;
}

export function applyRefund(data: AppData, ledgerIds: string[], now = new Date()): string[] {
  const refunded: string[] = [];
  for (const ledgerId of ledgerIds) {
    const row = data.creditLedger.find((item) => item.id === ledgerId);
    if (!row || row.status === "refunded" || row.delta >= 0) continue;
    const grant = row.grantId ? data.creditGrants.find((item) => item.id === row.grantId) : undefined;
    if (grant) {
      const restored = grant.remaining + Math.abs(row.delta);
      grant.remaining = Math.min(grant.amount, restored);
      if (grant.remaining < 0) grant.remaining = 0;
      grant.updatedAt = now.toISOString();
    }
    row.status = "refunded";
    data.creditLedger.push({
      id: uid(),
      organizationId: row.organizationId,
      workspaceId: row.workspaceId,
      userId: row.userId,
      action: `${row.action}_refund`,
      delta: Math.abs(row.delta),
      grantId: row.grantId,
      refType: row.refType,
      refId: row.refId,
      status: "refunded",
      createdAt: now.toISOString(),
    });
    refunded.push(row.id);
  }
  return refunded;
}

export async function chargeCredits(
  repo: Repository,
  input: {
    organizationId: string;
    workspaceId?: string | null;
    userId?: string | null;
    action: string;
    cost: number;
    refType?: string | null;
    refId?: string | null;
  },
): Promise<CreditLedgerRecord[]> {
  return repo.transaction(async (data) => {
    planDeductions(data.creditGrants, input.organizationId, input.cost);
    await Promise.resolve();
    return applyCharge(data, input);
  });
}

export async function refundCredits(repo: Repository, ledgerIds: string[]): Promise<string[]> {
  return repo.transaction((data) => applyRefund(data, ledgerIds));
}

export function creditSummary(data: AppData, organizationId: string, now = new Date()) {
  const grants = usableGrants(data.creditGrants, organizationId, now);
  const monthly = grants.filter((grant) => grant.kind === "monthly" || grant.kind === "trial").reduce((sum, grant) => sum + grant.remaining, 0);
  const purchased = grants.filter((grant) => grant.kind === "purchased" || grant.kind === "refund").reduce((sum, grant) => sum + grant.remaining, 0);
  return {
    monthly,
    purchased,
    total: monthly + purchased,
    grants: data.creditGrants.filter((grant) => grant.organizationId === organizationId),
    ledger: data.creditLedger
      .filter((row) => row.organizationId === organizationId)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
