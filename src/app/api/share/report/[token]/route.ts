import { NextRequest } from "next/server";
import { readSharedReport } from "@/server/domain/phase3";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const report = await readSharedReport(getRepository(), token);
    return json({ report });
  } catch (error) {
    return jsonError(error);
  }
}
