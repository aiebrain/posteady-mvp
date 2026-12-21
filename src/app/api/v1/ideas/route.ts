import { NextRequest } from "next/server";
import { createMaterial, listBoard } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const board = await listBoard(getRepository(), ctx.user.id, req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id);
    return json(board);
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      mode?: "auto_search" | "manual_search" | "ai_create" | "file";
      query?: string;
      personaId?: string | null;
      fileName?: string;
      text?: string;
    }>(req);
    const result = await createMaterial(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      mode: body.mode ?? "manual_search",
      query: body.query,
      personaId: body.personaId,
      fileName: body.fileName,
      text: body.text,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
