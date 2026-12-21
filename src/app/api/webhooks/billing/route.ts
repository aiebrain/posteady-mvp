import { NextRequest } from "next/server";
import { handleBillingWebhook } from "@/server/domain/phase3";
import { json, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    const signature = req.headers.get("x-posteady-signature") ?? req.headers.get("x-hub-signature-256");
    const result = await handleBillingWebhook(getRepository(), raw, signature);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
