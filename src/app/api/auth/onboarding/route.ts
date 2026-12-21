import { NextRequest } from "next/server";
import { completeOnboarding } from "@/server/domain/auth";
import type { UsagePurpose } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ organizationName?: string; purpose?: UsagePurpose }>(req);
    const organization = await completeOnboarding(getRepository(), ctx.user.id, {
      organizationName: body.organizationName ?? "",
      purpose: body.purpose ?? "create_and_publish",
    });
    return json({ organization });
  } catch (error) {
    return jsonError(error);
  }
}
