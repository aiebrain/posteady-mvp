import { NextRequest } from "next/server";
import { redeemConnectLink } from "@/server/domain/phase3";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const link = await redeemConnectLink(getRepository(), token);
    return json({ link });
  } catch (error) {
    return jsonError(error);
  }
}
