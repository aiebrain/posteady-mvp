import { NextRequest } from "next/server";
import { issueApiKey, listApiKeys } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const keys = await listApiKeys(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ keys });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ name?: string; workspaceId?: string }>(req);
    const key = await issueApiKey(getRepository(), ctx.user.id, body.workspaceId ?? ctx.workspace.id, body.name ?? "API 키");
    return json({ key }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
