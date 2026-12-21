import { NextRequest } from "next/server";
import { getBilling } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const billing = await getBilling(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ billing });
  } catch (error) {
    return jsonError(error);
  }
}
