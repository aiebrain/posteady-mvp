import { NextRequest } from "next/server";
import { saveLocalizationSetting } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; language?: string; country?: string; toneGuideline?: string; closingCta?: string; requiredPhrases?: string[] }>(req);
    const localization = await saveLocalizationSetting(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      language: body.language ?? "ko",
      country: body.country,
      toneGuideline: body.toneGuideline,
      closingCta: body.closingCta,
      requiredPhrases: body.requiredPhrases,
    });
    return json({ localization });
  } catch (error) {
    return jsonError(error);
  }
}
