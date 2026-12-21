import { NextRequest } from "next/server";
import { createRankTarget } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; keyword?: string; targetUrl?: string; channel?: "blog" | "cafe" | "clip" | "kin" | "place" | "shopping"; checkHourKst?: number }>(req);
    const target = await createRankTarget(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      keyword: body.keyword ?? "",
      targetUrl: body.targetUrl ?? "",
      channel: body.channel ?? "blog",
      checkHourKst: body.checkHourKst ?? 8,
    });
    return json({ target }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
