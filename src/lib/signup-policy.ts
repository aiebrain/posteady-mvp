import { timingSafeEqual } from "crypto";
import { getEnv, isDemoMode } from "@/lib/env";

/**
 * Local demo can create accounts so the app and tests still boot.
 * Hosted, production, and Supabase-backed runs cannot. SIGNUP_OPEN=0
 * closes signup even in local demo. It cannot reopen signup on a hosted run.
 */
export function isOpenSignupEnabled(): boolean {
  const override = process.env.SIGNUP_OPEN?.trim().toLowerCase();
  if (override === "0" || override === "false") return false;
  if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") return true;
  if ((process.env.CURSOR_APP_ID ?? "").trim() !== "" || process.env.NODE_ENV === "production") return false;
  return isDemoMode();
}

function codeMatches(expected: string, provided: string | undefined): boolean {
  const wanted = expected.trim();
  const given = provided?.trim() ?? "";
  if (!wanted || !given) return false;
  const left = Buffer.from(wanted);
  const right = Buffer.from(given);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function signupPermitted(input: {
  email: string;
  signupCode?: string | null;
  emailVerified: boolean;
  inviteTokenMatches: boolean;
  pendingInviteForEmail: boolean;
}): boolean {
  if (isOpenSignupEnabled()) return true;
  const env = getEnv();
  const allow = env.ALLOWED_SIGNUP_EMAILS.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (allow.includes(input.email)) return true;
  if (codeMatches(env.SIGNUP_INVITE_CODE, input.signupCode ?? undefined)) return true;
  if (input.inviteTokenMatches) return true;
  if (input.emailVerified && input.pendingInviteForEmail) return true;
  return false;
}
