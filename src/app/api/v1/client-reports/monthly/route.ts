import { runMonthlyReports } from "@/server/domain/phase3";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST() {
  try {
    const result = await runMonthlyReports(getRepository());
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
