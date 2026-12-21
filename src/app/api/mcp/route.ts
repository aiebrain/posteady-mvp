import { NextRequest } from "next/server";
import { handleMcp } from "@/server/domain/phase3";
import { json, jsonError, readJson } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ method?: string; id?: unknown; params?: { name?: string; arguments?: Record<string, unknown> } }>(req);
    const result = await handleMcp(getRepository(), req.headers.get("authorization") ?? "", body);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
