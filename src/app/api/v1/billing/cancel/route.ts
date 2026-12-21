import { NextRequest } from "next/server";
import { cancelSubscription } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const subscription = await cancelSubscription(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ subscription });
  } catch (error) {
    return jsonError(error);
  }
}
