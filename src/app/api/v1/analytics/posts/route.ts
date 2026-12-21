import { NextRequest } from "next/server";
import { exportPostMetrics } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const format = req.nextUrl.searchParams.get("export") === "csv" ? "csv" : "json";
    const exported = await exportPostMetrics(getRepository(), ctx.user.id, ctx.workspace.id, format);
    if (format === "csv") {
      return new Response(exported.body, { headers: { "content-type": "text/csv; charset=utf-8" } });
    }
    return json(JSON.parse(exported.body || "[]"));
  } catch (error) {
    return jsonError(error);
  }
}
