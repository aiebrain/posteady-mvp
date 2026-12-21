import { NextRequest } from "next/server";
import { runIdempotentJob } from "@/server/domain/phase3";
import { json, jsonError, readJson } from "@/server/http";
import { getRepository } from "@/server/repository";
import { ApiError } from "@/lib/errors";

export async function POST(req: NextRequest) {
  try {
    const header = req.headers.get("authorization") ?? "";
    const secret = header.replace(/^Bearer\s+/i, "").trim();
    if (!secret) throw new ApiError(401, "UNAUTHENTICATED", "API 키가 필요합니다.");
    const body = await readJson<{ requestId?: string; payload?: Record<string, unknown> }>(req);
    const job = await runIdempotentJob(getRepository(), secret, body.requestId ?? "", body.payload ?? {});
    return json({ job });
  } catch (error) {
    return jsonError(error);
  }
}
