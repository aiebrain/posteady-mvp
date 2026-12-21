import { NextRequest } from "next/server";
import { json, jsonError, requireUser } from "@/server/http";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    return json({
      user: ctx.user,
      organization: ctx.organization,
      workspace: ctx.workspace,
      workspaces: ctx.workspaces,
    });
  } catch (error) {
    return jsonError(error);
  }
}
