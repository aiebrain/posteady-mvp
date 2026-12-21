import { NextRequest } from "next/server";
import { updateDraft } from "@/server/domain/drafts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ body?: string; version?: number }>(req);
    const draft = await updateDraft(getRepository(), ctx.user.id, id, {
      body: body.body ?? "",
      version: body.version ?? 0,
    });
    return json({ draft });
  } catch (error) {
    return jsonError(error);
  }
}
