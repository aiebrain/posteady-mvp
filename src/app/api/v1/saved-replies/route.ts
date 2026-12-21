import { NextRequest } from "next/server";
import { saveReply } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ title?: string; body?: string; workspaceId?: string }>(req);
    const reply = await saveReply(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      title: body.title,
      body: body.body ?? "",
    });
    return json({ reply }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
