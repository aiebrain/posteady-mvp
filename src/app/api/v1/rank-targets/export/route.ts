import { NextRequest } from "next/server";
import { exportRanks } from "@/server/domain/phase3";
import { jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const exported = await exportRanks(getRepository(), ctx.user.id, ctx.workspace.id);
    return new Response(exported.csv, { headers: { "content-type": "text/csv; charset=utf-8" } });
  } catch (error) {
    return jsonError(error);
  }
}
