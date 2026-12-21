import { NextRequest } from "next/server";
import { updateProduct } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ name?: string; price?: string; purchaseUrl?: string; allowedClaims?: string[] }>(req);
    const product = await updateProduct(getRepository(), ctx.user.id, id, body);
    return json({ product });
  } catch (error) {
    return jsonError(error);
  }
}
