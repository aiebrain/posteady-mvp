import { NextRequest } from "next/server";
import { opsDashboard } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const ops = await opsDashboard(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ ops });
  } catch (error) {
    return jsonError(error);
  }
}
