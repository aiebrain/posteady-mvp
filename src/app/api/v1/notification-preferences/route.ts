import { NextRequest } from "next/server";
import { saveNotificationPreferences } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ email?: boolean; webPush?: boolean; kakao?: boolean }>(req);
    const preferences = await saveNotificationPreferences(getRepository(), ctx.user.id, body);
    return json({ preferences });
  } catch (error) {
    return jsonError(error);
  }
}
