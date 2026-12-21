import { NextRequest } from "next/server";
import { analyzePersona } from "@/server/domain/personas";
import type { PersonaSlot } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      method?: "own" | "brand_description";
      accountId?: string | null;
      slot?: PersonaSlot;
      name?: string;
      brandText?: string;
    }>(req);
    const result = await analyzePersona(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      method: body.method ?? "brand_description",
      accountId: body.accountId,
      slot: body.slot ?? "A",
      name: body.name,
      brandText: body.brandText,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
