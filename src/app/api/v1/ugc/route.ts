import { NextRequest } from "next/server";
import { requestUgcPermission } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ socialAccountId?: string; platformPostId?: string }>(req);
    const result = await requestUgcPermission(getRepository(), ctx.user.id, {
      socialAccountId: body.socialAccountId ?? "",
      platformPostId: body.platformPostId ?? "",
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
