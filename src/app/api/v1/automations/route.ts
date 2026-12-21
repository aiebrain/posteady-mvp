import { NextRequest } from "next/server";
import { createAutomation } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      socialAccountId?: string;
      triggerType?: "comment" | "dm";
      keywordMode?: "any" | "keywords";
      keywords?: string[];
      actions?: { type: "dm" | "public_reply" | "hide" | "email_resource" | "lead"; text?: string }[];
    }>(req);
    const automation = await createAutomation(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      socialAccountId: body.socialAccountId ?? "",
      triggerType: body.triggerType ?? "comment",
      keywordMode: body.keywordMode ?? "any",
      keywords: body.keywords,
      actions: body.actions ?? [],
    });
    return json({ automation }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
