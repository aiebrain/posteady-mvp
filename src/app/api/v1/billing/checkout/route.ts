import { NextRequest } from "next/server";
import { startCheckout } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ planCode?: string; provider?: "domestic" | "international"; billingCycle?: "monthly" | "annual"; workspaceId?: string }>(req);
    const checkout = await startCheckout(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      planCode: body.planCode ?? "",
      provider: body.provider,
      billingCycle: body.billingCycle,
    });
    return json({ checkout });
  } catch (error) {
    return jsonError(error);
  }
}
