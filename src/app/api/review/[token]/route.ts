import { NextRequest } from "next/server";
import { reviewByToken } from "@/server/domain/phase3";
import { json, jsonError, readJson } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const result = await reviewByToken(getRepository(), token);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const body = await readJson<{ decision?: "approve" | "request_changes"; reason?: string }>(req);
    const result = await reviewByToken(getRepository(), token, { decision: body.decision ?? "approve", reason: body.reason });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
