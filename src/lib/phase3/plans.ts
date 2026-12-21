import { ApiError } from "@/lib/errors";

export const PLAN_CODES = ["scheduler", "creator", "pro", "factory", "naver_rank"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const FEATURES = [
  "schedule",
  "analytics",
  "inbox",
  "x_dm",
  "comment_automation",
  "email_resource",
  "idea_search",
  "ai_content",
  "roles",
  "approvals",
  "client_links",
  "client_reports",
  "competitor_spy",
  "sponsored_posts",
  "kakao",
  "link_pixels",
  "api",
  "pipelines",
  "naver_rank",
] as const;
export type Feature = (typeof FEATURES)[number];

export type QuotaKey =
  | "accounts"
  | "users"
  | "workspaces"
  | "ideaSources"
  | "pipelines"
  | "storageBytes"
  | "naverKeywords"
  | "apiCalls"
  | "linkPages";

export interface PlanLimits {
  accounts: number | null;
  users: number | null;
  workspaces: number | null;
  ideaSources: number | null;
  pipelines: number | null;
  storageBytes: number | null;
  naverKeywords: number | null;
  apiCalls: number | null;
  linkPages: number;
  unpaidLinkPages: number;
}

const GB = 1024 * 1024 * 1024;

const FEATURE_MATRIX: Record<PlanCode, Record<Feature, boolean>> = {
  scheduler: {
    schedule: true,
    analytics: false,
    inbox: false,
    x_dm: false,
    comment_automation: false,
    email_resource: false,
    idea_search: false,
    ai_content: true,
    roles: false,
    approvals: false,
    client_links: false,
    client_reports: false,
    competitor_spy: false,
    sponsored_posts: false,
    kakao: false,
    link_pixels: false,
    api: true,
    pipelines: false,
    naver_rank: false,
  },
  creator: {
    schedule: true,
    analytics: true,
    inbox: true,
    x_dm: false,
    comment_automation: true,
    email_resource: false,
    idea_search: true,
    ai_content: true,
    roles: false,
    approvals: false,
    client_links: false,
    client_reports: false,
    competitor_spy: true,
    sponsored_posts: false,
    kakao: false,
    link_pixels: true,
    api: true,
    pipelines: true,
    naver_rank: true,
  },
  pro: {
    schedule: true,
    analytics: true,
    inbox: true,
    x_dm: true,
    comment_automation: true,
    email_resource: true,
    idea_search: true,
    ai_content: true,
    roles: true,
    approvals: true,
    client_links: true,
    client_reports: true,
    competitor_spy: true,
    sponsored_posts: true,
    kakao: true,
    link_pixels: true,
    api: true,
    pipelines: true,
    naver_rank: true,
  },
  factory: {
    schedule: true,
    analytics: true,
    inbox: true,
    x_dm: true,
    comment_automation: true,
    email_resource: true,
    idea_search: true,
    ai_content: true,
    roles: true,
    approvals: true,
    client_links: true,
    client_reports: true,
    competitor_spy: true,
    sponsored_posts: true,
    kakao: true,
    link_pixels: true,
    api: true,
    pipelines: true,
    naver_rank: true,
  },
  naver_rank: {
    schedule: false,
    analytics: false,
    inbox: false,
    x_dm: false,
    comment_automation: false,
    email_resource: false,
    idea_search: false,
    ai_content: false,
    roles: false,
    approvals: false,
    client_links: false,
    client_reports: false,
    competitor_spy: false,
    sponsored_posts: false,
    kakao: false,
    link_pixels: false,
    api: true,
    pipelines: false,
    naver_rank: true,
  },
};

export const PLAN_PRICES_KRW: Record<PlanCode, number> = {
  scheduler: 19000,
  creator: 39000,
  pro: 99000,
  factory: 199000,
  naver_rank: 10000,
};

export const ADDON_PRICE_KRW = 7000;
export const NAVER_KEYWORD_PACK = 100;
export const NAVER_PACK_PRICE_KRW = 10000;

export function isPlanCode(value: string): value is PlanCode {
  return (PLAN_CODES as readonly string[]).includes(value);
}

export function planFeatures(plan: PlanCode): Record<Feature, boolean> {
  return FEATURE_MATRIX[plan];
}

export function featureEnabled(plan: PlanCode | null, feature: Feature, options?: { trialing?: boolean }): boolean {
  if (options?.trialing && (feature === "client_links" || feature === "approvals" || feature === "roles")) return true;
  if (!plan) return false;
  return FEATURE_MATRIX[plan][feature];
}

export function baseLimits(plan: PlanCode | null, accountQuantity = 1): PlanLimits {
  const accounts = Math.max(1, accountQuantity);
  if (plan === "factory") {
    return {
      accounts: null,
      users: null,
      workspaces: null,
      ideaSources: 200,
      pipelines: 30,
      storageBytes: 300 * GB,
      naverKeywords: 300,
      apiCalls: 200000,
      linkPages: 5,
      unpaidLinkPages: 3,
    };
  }
  if (plan === "pro") {
    return {
      accounts: 30,
      users: 5,
      workspaces: 5,
      ideaSources: 50,
      pipelines: 10,
      storageBytes: 100 * GB,
      naverKeywords: 100,
      apiCalls: 50000,
      linkPages: 5,
      unpaidLinkPages: 3,
    };
  }
  if (plan === "creator") {
    return {
      accounts: 3,
      users: 1,
      workspaces: null,
      ideaSources: 15,
      pipelines: 3,
      storageBytes: 30 * GB,
      naverKeywords: 10,
      apiCalls: 10000,
      linkPages: 5,
      unpaidLinkPages: 3,
    };
  }
  if (plan === "naver_rank") {
    const packs = Math.max(1, Math.round(accountQuantity));
    return {
      accounts: 0,
      users: 1,
      workspaces: 1,
      ideaSources: 0,
      pipelines: 0,
      storageBytes: 0,
      naverKeywords: Math.min(10000, packs * NAVER_KEYWORD_PACK),
      apiCalls: 10000,
      linkPages: 5,
      unpaidLinkPages: 3,
    };
  }
  const workspaceCap = Math.min(20, Math.max(1, Math.ceil(accounts / 5)));
  return {
    accounts,
    users: 1,
    workspaces: workspaceCap,
    ideaSources: 0,
    pipelines: 0,
    storageBytes: Math.min(100, Math.max(10, accounts * 10)) * GB,
    naverKeywords: 0,
    apiCalls: Math.max(10000, accounts * 1000),
    linkPages: 5,
    unpaidLinkPages: 3,
  };
}

export function applyAddons(limits: PlanLimits, addons: Record<string, number> | undefined, paid: boolean): PlanLimits {
  const extra = addons ?? {};
  const add = (value: number | null, key: string) => (value === null ? null : value + (extra[key] ?? 0));
  return {
    ...limits,
    accounts: add(limits.accounts, "accounts"),
    users: add(limits.users, "users"),
    workspaces: add(limits.workspaces, "workspaces"),
    naverKeywords: add(limits.naverKeywords, "naverKeywords"),
    linkPages: paid ? limits.linkPages : limits.unpaidLinkPages,
  };
}

export function minCollectIntervalHours(plan: PlanCode | null): number {
  if (plan === "factory") return 6;
  if (plan === "pro") return 12;
  return 24;
}

export function assertWithinLimit(key: QuotaKey, usage: number, delta: number, limit: number | null): void {
  if (limit === null) return;
  if (usage + delta > limit) {
    throw new ApiError(403, "PLAN_REQUIRED", "현재 플랜 한도를 초과했습니다.", { key, limit, usage });
  }
}

export function assertFeature(plan: PlanCode | null, feature: Feature, options?: { trialing?: boolean }): void {
  if (!featureEnabled(plan, feature, options)) {
    throw new ApiError(403, "PLAN_REQUIRED", "이 기능은 상위 플랜에서 사용할 수 있습니다.", { feature, plan });
  }
}
