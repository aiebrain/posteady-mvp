import { NextRequest } from "next/server";
import { issueMcpToken } from "@/server/domain/phase3";
import { json, jsonError, readJson } from "@/server/http";
import { getRepository } from "@/server/repository";
import { ApiError } from "@/lib/errors";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ grant_type?: string; client_secret?: string }>(req);
    if (body.grant_type !== "client_credentials" || !body.client_secret) {
      throw new ApiError(401, "UNAUTHENTICATED", "OAuth client_credentials 가 필요합니다.");
    }
    const token = await issueMcpToken(getRepository(), body.client_secret);
    return json(token);
  } catch (error) {
    return jsonError(error);
  }
}
