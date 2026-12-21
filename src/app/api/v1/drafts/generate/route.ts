import { NextRequest } from "next/server";
import { generateDraft } from "@/server/domain/drafts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      sourceType?: "link" | "text" | "file";
      source?: string;
      personaId?: string | null;
      instructions?: string;
      fileName?: string;
    }>(req);
    const result = await generateDraft(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      sourceType: body.sourceType ?? "text",
      source: body.source ?? "",
      personaId: body.personaId,
      instructions: body.instructions,
      fileName: body.fileName,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
