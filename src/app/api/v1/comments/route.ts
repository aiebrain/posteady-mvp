import { NextRequest } from "next/server";
import { listComments } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const comments = await listComments(getRepository(), ctx.user.id, ctx.workspace.id, req.nextUrl.searchParams.get("unanswered") === "true");
    return json({ comments });
  } catch (error) {
    return jsonError(error);
  }
}
