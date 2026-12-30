import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" || value === undefined ? undefined : value);

const serverSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(
    (value) => (value === undefined || value === "" ? "http://localhost:3000" : value),
    z.string().url(),
  ),
  NEXT_PUBLIC_SUPABASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  TOKEN_ENCRYPTION_KEY: z.string().optional().default(""),
  ALLOWED_SIGNUP_EMAILS: z.string().optional().default(""),
  SIGNUP_INVITE_CODE: z.string().optional().default(""),
  CRON_SECRET: z.string().optional().default(""),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENROUTER_API_KEY: z.string().optional().default(""),
  OPENROUTER_MODEL: z.string().optional().default("openai/gpt-4o-mini"),
  THREADS_CLIENT_ID: z.string().optional().default(""),
  THREADS_CLIENT_SECRET: z.string().optional().default(""),
  X_CLIENT_ID: z.string().optional().default(""),
  X_CLIENT_SECRET: z.string().optional().default(""),
  LINKEDIN_CLIENT_ID: z.string().optional().default(""),
  LINKEDIN_CLIENT_SECRET: z.string().optional().default(""),
  META_CLIENT_ID: z.string().optional().default(""),
  META_CLIENT_SECRET: z.string().optional().default(""),
  TIKTOK_CLIENT_KEY: z.string().optional().default(""),
  TIKTOK_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
});

export type AppEnv = z.infer<typeof serverSchema>;

let cached: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cached) return cached;
  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`환경 변수가 올바르지 않습니다.\n${message}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvCache(): void {
  cached = null;
}

/** Demo mode keeps the app runnable with no Supabase project and no SNS app credentials. */
export function isDemoMode(env: AppEnv = getEnv()): boolean {
  return !env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}
