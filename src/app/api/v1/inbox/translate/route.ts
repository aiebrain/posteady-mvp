import { NextRequest } from "next/server";
import { translateText } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ text?: string; workspaceId?: string }>(req);
    const result = await translateText(getRepository(), ctx.user.id, body.workspaceId ?? ctx.workspace.id, body.text ?? "");
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
