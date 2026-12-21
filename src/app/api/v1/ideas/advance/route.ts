import { NextRequest } from "next/server";
import { advanceBoard } from "@/server/domain/phase2-content";
import type { BoardStage } from "@/lib/phase2/rules";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; kind?: "idea" | "draft"; id?: string; to?: BoardStage; accountId?: string | null; scheduledAt?: string | null }>(req);
    const result = await advanceBoard(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      kind: body.kind ?? "idea",
      id: body.id ?? "",
      to: body.to ?? "draft",
      accountId: body.accountId,
      scheduledAt: body.scheduledAt,
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
