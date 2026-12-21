import { NextRequest } from "next/server";
import { acceptInvite } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ token?: string }>(req);
    const result = await acceptInvite(getRepository(), ctx.user.id, body.token ?? "");
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
