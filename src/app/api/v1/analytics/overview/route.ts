import { NextRequest } from "next/server";
import { analyticsOverview } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const from = req.nextUrl.searchParams.get("from") ?? new Date(Date.now() - 7 * 86400000).toISOString();
    const to = req.nextUrl.searchParams.get("to") ?? new Date().toISOString();
    const overview = await analyticsOverview(getRepository(), ctx.user.id, ctx.workspace.id, from, to);
    return json({ overview });
  } catch (error) {
    return jsonError(error);
  }
}
