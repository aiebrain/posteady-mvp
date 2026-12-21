import { NextRequest } from "next/server";
import { getEnv, isDemoMode } from "@/lib/env";
import { ApiError } from "@/lib/errors";
import { runPublisher } from "@/server/publish/worker";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const env = getEnv();
    const provided = req.headers.get("x-cron-secret") ?? "";
    if (env.CRON_SECRET) {
      if (provided !== env.CRON_SECRET) throw new ApiError(401, "UNAUTHENTICATED", "크론 비밀키가 올바르지 않습니다.");
    } else if (!isDemoMode(env)) {
      throw new ApiError(401, "UNAUTHENTICATED", "CRON_SECRET이 설정되지 않았습니다.");
    }
    const result = await runPublisher(getRepository());
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
