import { runRankChecks } from "@/server/domain/phase3";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST() {
  try {
    const result = await runRankChecks(getRepository());
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
