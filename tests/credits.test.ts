import { afterEach, describe, expect, it } from "vitest";
import { availableCredits, chargeCredits, CREDIT_COSTS, refundCredits } from "@/server/domain/credits";
import { generateDraft } from "@/server/domain/drafts";
import { analyzePersona } from "@/server/domain/personas";
import { setRepositoryForTests } from "@/server/repository";
import { uid } from "@/lib/ids";
import { setupUser } from "./helpers";

afterEach(() => setRepositoryForTests(null));

describe("credit ledger", () => {
  it("spends monthly grants before purchased top-ups and skips expired monthly credits", async () => {
    const user = await setupUser();
    const orgId = user.organization.id;
    await user.repo.transaction((data) => {
      const monthly = data.creditGrants[0]!;
      monthly.remaining = 3;
      monthly.amount = 1500;
      data.creditGrants.push({
        id: uid(),
        organizationId: orgId,
        kind: "monthly",
        amount: 10,
        remaining: 10,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      data.creditGrants.push({
        id: uid(),
        organizationId: orgId,
        kind: "purchased",
        amount: 20,
        remaining: 20,
        expiresAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });
    const rows = await chargeCredits(user.repo, { organizationId: orgId, action: "draft_from_text", cost: 5, refType: "test", refId: null });
    expect(rows).toHaveLength(2);
    const monthly = user.repo.data.creditGrants.find((grant) => grant.kind === "monthly" && grant.expiresAt && new Date(grant.expiresAt) > new Date());
    const purchased = user.repo.data.creditGrants.find((grant) => grant.kind === "purchased");
    const expired = user.repo.data.creditGrants.find((grant) => grant.expiresAt && new Date(grant.expiresAt) < new Date());
    expect(monthly?.remaining).toBe(0);
    expect(purchased?.remaining).toBe(18);
    expect(expired?.remaining).toBe(10);
  });

  it("rejects insufficient credits without changing the balance", async () => {
    const user = await setupUser("poor@example.com");
    await user.repo.transaction((data) => {
      data.creditGrants[0]!.remaining = 4;
    });
    await expect(chargeCredits(user.repo, {
      organizationId: user.organization.id,
      action: "draft_from_link",
      cost: CREDIT_COSTS.draft_from_link,
    })).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_CREDITS" });
    expect(availableCredits(user.repo.data.creditGrants, user.organization.id)).toBe(4);
  });

  it("never goes negative when many charges race", async () => {
    const user = await setupUser("race@example.com");
    await user.repo.transaction((data) => {
      data.creditGrants[0]!.remaining = 10;
      data.creditGrants[0]!.amount = 10;
    });
    const results = await Promise.all(Array.from({ length: 25 }, () =>
      chargeCredits(user.repo, { organizationId: user.organization.id, action: "unit", cost: 1 }).then(() => "ok" as const).catch((error: { code?: string }) => error.code),
    ));
    const balance = availableCredits(user.repo.data.creditGrants, user.organization.id);
    expect(results.filter((item) => item === "ok")).toHaveLength(10);
    expect(results.filter((item) => item === "INSUFFICIENT_CREDITS")).toHaveLength(15);
    expect(balance).toBe(0);
    expect(user.repo.data.creditGrants.every((grant) => grant.remaining >= 0)).toBe(true);
  });

  it("refunds a failed draft and a failed persona analysis exactly once", async () => {
    const user = await setupUser("refund@example.com");
    const orgId = user.organization.id;
    const before = availableCredits(user.repo.data.creditGrants, orgId);
    await expect(generateDraft(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      sourceType: "text",
      source: "실패시켜 주세요 [[fail]]",
    })).rejects.toMatchObject({ code: "GENERATION_FAILED" });
    expect(availableCredits(user.repo.data.creditGrants, orgId)).toBe(before);
    expect(user.repo.data.drafts).toHaveLength(0);
    expect(user.repo.data.creditLedger.some((row) => row.action === "draft_from_text_refund")).toBe(true);
    const ledgerIds = user.repo.data.creditLedger.filter((row) => row.action === "draft_from_text").map((row) => row.id);
    await refundCredits(user.repo, ledgerIds);
    expect(availableCredits(user.repo.data.creditGrants, orgId)).toBe(before);

    await expect(analyzePersona(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      method: "brand_description",
      slot: "A",
      brandText: "이 브랜드는 담백한 말로 제품을 설명합니다 [[fail]]",
    })).rejects.toMatchObject({ code: "GENERATION_FAILED" });
    expect(user.repo.data.personas).toHaveLength(0);
    expect(availableCredits(user.repo.data.creditGrants, orgId)).toBe(before);
  });
});
