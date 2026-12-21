import { NextRequest } from "next/server";
import { putApprovalPolicy } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ flow?: "off" | "approve_only" | "review_then_approve"; reviewers?: string[]; approvers?: string[] }>(req);
    const policy = await putApprovalPolicy(getRepository(), ctx.user.id, id, { flow: body.flow ?? "off", reviewers: body.reviewers, approvers: body.approvers });
    return json({ policy });
  } catch (error) {
    return jsonError(error);
  }
}
