import { NextRequest } from "next/server";
import { analyzeLongform } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; fileName?: string; sourceUrl?: string; durationSec?: number; bytes?: number }>(req);
    const result = await analyzeLongform(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      fileName: body.fileName,
      sourceUrl: body.sourceUrl,
      durationSec: body.durationSec ?? 0,
      bytes: body.bytes ?? 0,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
