import { NextRequest } from "next/server";
import { logout } from "@/server/domain/auth";
import { clearSession, jsonError } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const sessionId = req.cookies.get("posteady_session")?.value;
    if (sessionId) await logout(getRepository(), sessionId);
    return clearSession();
  } catch (error) {
    return jsonError(error);
  }
}
