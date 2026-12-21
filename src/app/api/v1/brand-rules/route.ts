import { NextRequest } from "next/server";
import { getBrandRules, saveBrandRules, saveProduct } from "@/server/domain/phase2-content";
import type { BrandRuleSet } from "@/lib/phase2/rules";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const result = await getBrandRules(getRepository(), ctx.user.id, req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id, req.nextUrl.searchParams.get("groupId"));
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; accountGroupId?: string | null; rules?: BrandRuleSet; product?: { name: string; price?: string; purchaseUrl?: string; purchaseLinkPosition?: "first_comment" | "body" } }>(req);
    if (body.product) {
      const product = await saveProduct(getRepository(), ctx.user.id, { workspaceId: body.workspaceId ?? ctx.workspace.id, ...body.product });
      return json({ product });
    }
    const rule = await saveBrandRules(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      accountGroupId: body.accountGroupId,
      rules: body.rules ?? { properNouns: [], forbiddenWords: [], requiredPhrases: [], claimPatterns: [] },
    });
    return json({ rule });
  } catch (error) {
    return jsonError(error);
  }
}
