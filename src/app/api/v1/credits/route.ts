import { NextRequest } from "next/server";
import { creditSummary } from "@/server/domain/credits";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const summary = await getRepository().transaction((data) => creditSummary(data, ctx.organization.id));
    return json(summary);
  } catch (error) {
    return jsonError(error);
  }
}
