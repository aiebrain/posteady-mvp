import { accountRejectionReason, type ConnectProfile } from "@/lib/account-rules";
import { getEnv } from "@/lib/env";
import { ApiError } from "@/lib/errors";
import type { Platform } from "@/lib/platforms";
import { pkceHexChallenge } from "@/server/oauth/pkce";

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

export interface OAuthAdapter {
  platform: Platform;
  mode: "mock" | "live";
  buildAuthorizeUrl(input: { state: string; redirectUri: string; codeChallenge: string; verifier: string }): string;
  exchangeCode(input: { code: string; redirectUri: string; codeVerifier: string }): Promise<OAuthTokens>;
  fetchProfile(accessToken: string): Promise<ConnectProfile>;
}

export function platformHasLiveCredentials(platform: Platform): boolean {
  const env = getEnv();
  if (platform === "threads") return Boolean(env.THREADS_CLIENT_ID && env.THREADS_CLIENT_SECRET);
  if (platform === "x") return Boolean(env.X_CLIENT_ID && env.X_CLIENT_SECRET);
  if (platform === "linkedin") return Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET);
  if (platform === "instagram" || platform === "facebook") return Boolean(env.META_CLIENT_ID && env.META_CLIENT_SECRET);
  if (platform === "tiktok") return Boolean(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET);
  if (platform === "youtube") return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  return false;
}

function mockAdapter(platform: Platform): OAuthAdapter {
  return {
    platform,
    mode: "mock",
    buildAuthorizeUrl({ state }) {
      return `/oauth/mock/${platform}?state=${encodeURIComponent(state)}`;
    },
    async exchangeCode() {
      throw new ApiError(501, "OAUTH_NOT_CONFIGURED", "모의 연결은 동의 화면에서 완료됩니다.");
    },
    async fetchProfile() {
      throw new ApiError(501, "OAUTH_NOT_CONFIGURED", "모의 연결은 동의 화면에서 완료됩니다.");
    },
  };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new ApiError(502, "OAUTH_EXCHANGE_FAILED", "플랫폼 인증 서버가 요청을 거절했습니다.");
  }
  return body;
}

function tokenFrom(body: Record<string, unknown>): OAuthTokens {
  const accessToken = String(body.access_token ?? "");
  if (!accessToken) throw new ApiError(502, "OAUTH_EXCHANGE_FAILED", "액세스 토큰이 응답에 없습니다.");
  const refresh = body.refresh_token ? String(body.refresh_token) : undefined;
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : undefined;
  return { accessToken, refreshToken: refresh, expiresIn };
}

function liveThreads(): OAuthAdapter {
  const env = getEnv();
  return {
    platform: "threads",
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri }) {
      const url = new URL("https://threads.net/oauth/authorize");
      url.searchParams.set("client_id", env.THREADS_CLIENT_ID);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", "threads_basic,threads_content_publish");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("state", state);
      return url.toString();
    },
    async exchangeCode({ code, redirectUri }) {
      const body = await readJson(
        await fetch("https://graph.threads.net/oauth/access_token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: env.THREADS_CLIENT_ID,
            client_secret: env.THREADS_CLIENT_SECRET,
            grant_type: "authorization_code",
            redirect_uri: redirectUri,
            code,
          }),
        }),
      );
      return tokenFrom(body);
    },
    async fetchProfile(accessToken) {
      const url = new URL("https://graph.threads.net/v1.0/me");
      url.searchParams.set("fields", "id,username,name,threads_profile_picture_url");
      url.searchParams.set("access_token", accessToken);
      const body = await readJson(await fetch(url));
      return {
        platformAccountId: String(body.id ?? ""),
        accountType: "personal",
        username: String(body.username ?? ""),
        displayName: String(body.name ?? body.username ?? "Threads"),
        avatarUrl: body.threads_profile_picture_url ? String(body.threads_profile_picture_url) : null,
        samplePostCount: 0,
      };
    },
  };
}

function liveX(): OAuthAdapter {
  const env = getEnv();
  return {
    platform: "x",
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri, codeChallenge }) {
      const url = new URL("https://twitter.com/i/oauth2/authorize");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", env.X_CLIENT_ID);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", "tweet.read tweet.write users.read offline.access");
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
      return url.toString();
    },
    async exchangeCode({ code, redirectUri, codeVerifier }) {
      const credentials = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64");
      const body = await readJson(
        await fetch("https://api.twitter.com/2/oauth2/token", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${credentials}`,
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            code_verifier: codeVerifier,
            client_id: env.X_CLIENT_ID,
          }),
        }),
      );
      return tokenFrom(body);
    },
    async fetchProfile(accessToken) {
      const body = await readJson(
        await fetch("https://api.twitter.com/2/users/me?user.fields=name,username,profile_image_url", {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      );
      const data = (body.data ?? {}) as Record<string, unknown>;
      return {
        platformAccountId: String(data.id ?? ""),
        accountType: "personal",
        username: String(data.username ?? ""),
        displayName: String(data.name ?? data.username ?? "X"),
        avatarUrl: data.profile_image_url ? String(data.profile_image_url) : null,
        samplePostCount: 0,
      };
    },
  };
}

function liveLinkedIn(): OAuthAdapter {
  const env = getEnv();
  return {
    platform: "linkedin",
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri }) {
      const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", env.LINKEDIN_CLIENT_ID);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", "openid profile w_member_social");
      url.searchParams.set("state", state);
      return url.toString();
    },
    async exchangeCode({ code, redirectUri }) {
      const body = await readJson(
        await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            client_id: env.LINKEDIN_CLIENT_ID,
            client_secret: env.LINKEDIN_CLIENT_SECRET,
          }),
        }),
      );
      return tokenFrom(body);
    },
    async fetchProfile(accessToken) {
      const body = await readJson(await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } }));
      return {
        platformAccountId: String(body.sub ?? ""),
        accountType: "person",
        username: String(body.email ?? body.sub ?? ""),
        displayName: String(body.name ?? "LinkedIn"),
        avatarUrl: body.picture ? String(body.picture) : null,
        samplePostCount: 0,
      };
    },
  };
}

function liveMeta(platform: "instagram" | "facebook"): OAuthAdapter {
  const env = getEnv();
  const scopes = platform === "instagram" ? "instagram_basic,pages_show_list,instagram_content_publish,business_management" : "pages_show_list,pages_manage_posts,pages_read_engagement";
  return {
    platform,
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri }) {
      const url = new URL("https://www.facebook.com/v21.0/dialog/oauth");
      url.searchParams.set("client_id", env.META_CLIENT_ID);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("scope", scopes);
      url.searchParams.set("response_type", "code");
      return url.toString();
    },
    async exchangeCode({ code, redirectUri }) {
      const url = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
      url.searchParams.set("client_id", env.META_CLIENT_ID);
      url.searchParams.set("client_secret", env.META_CLIENT_SECRET);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("code", code);
      return tokenFrom(await readJson(await fetch(url)));
    },
    async fetchProfile(accessToken) {
      if (platform === "facebook") {
        const body = await readJson(await fetch(`https://graph.facebook.com/v21.0/me/accounts?access_token=${encodeURIComponent(accessToken)}`));
        const pages = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
        const page = pages[0];
        if (!page) {
          return { platformAccountId: "missing", accountType: "profile", username: "", displayName: "", samplePostCount: 0 };
        }
        return {
          platformAccountId: String(page.id ?? ""),
          accountType: "page",
          username: String(page.name ?? ""),
          displayName: String(page.name ?? "Facebook Page"),
          samplePostCount: 0,
        };
      }
      const body = await readJson(
        await fetch(
          `https://graph.facebook.com/v21.0/me/accounts?fields=instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(accessToken)}`,
        ),
      );
      const pages = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
      const ig = pages.map((page) => page.instagram_business_account as Record<string, unknown> | undefined).find(Boolean);
      if (!ig) {
        return { platformAccountId: "missing", accountType: "personal", username: "", displayName: "", samplePostCount: 0 };
      }
      return {
        platformAccountId: String(ig.id ?? ""),
        accountType: "business",
        username: String(ig.username ?? ""),
        displayName: String(ig.name ?? ig.username ?? "Instagram"),
        avatarUrl: ig.profile_picture_url ? String(ig.profile_picture_url) : null,
        samplePostCount: 0,
      };
    },
  };
}

function liveTikTok(): OAuthAdapter {
  const env = getEnv();
  return {
    platform: "tiktok",
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri, verifier }) {
      const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
      url.searchParams.set("client_key", env.TIKTOK_CLIENT_KEY);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "user.info.basic,video.publish");
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", pkceHexChallenge(verifier));
      url.searchParams.set("code_challenge_method", "S256");
      return url.toString();
    },
    async exchangeCode({ code, redirectUri, codeVerifier }) {
      const body = await readJson(
        await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_key: env.TIKTOK_CLIENT_KEY,
            client_secret: env.TIKTOK_CLIENT_SECRET,
            code,
            grant_type: "authorization_code",
            redirect_uri: redirectUri,
            code_verifier: codeVerifier,
          }),
        }),
      );
      return tokenFrom(body);
    },
    async fetchProfile(accessToken) {
      const body = await readJson(
        await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,username", {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      );
      const user = ((body.data as Record<string, unknown> | undefined)?.user ?? {}) as Record<string, unknown>;
      return {
        platformAccountId: String(user.open_id ?? ""),
        accountType: "personal",
        username: String(user.username ?? user.display_name ?? ""),
        displayName: String(user.display_name ?? "TikTok"),
        avatarUrl: user.avatar_url ? String(user.avatar_url) : null,
        samplePostCount: 0,
      };
    },
  };
}

function liveYouTube(): OAuthAdapter {
  const env = getEnv();
  return {
    platform: "youtube",
    mode: "live",
    buildAuthorizeUrl({ state, redirectUri, codeChallenge }) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly");
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
      return url.toString();
    },
    async exchangeCode({ code, redirectUri, codeVerifier }) {
      const body = await readJson(
        await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
            code_verifier: codeVerifier,
          }),
        }),
      );
      return tokenFrom(body);
    },
    async fetchProfile(accessToken) {
      const body = await readJson(
        await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      );
      const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
      const channel = items[0];
      if (!channel) {
        return { platformAccountId: "missing", accountType: "google", username: "", displayName: "", channelId: null, samplePostCount: 0 };
      }
      const snippet = (channel.snippet ?? {}) as Record<string, unknown>;
      const thumbs = (snippet.thumbnails ?? {}) as Record<string, { url?: string }>;
      return {
        platformAccountId: String(channel.id ?? ""),
        accountType: "channel",
        username: String(snippet.customUrl ?? snippet.title ?? ""),
        displayName: String(snippet.title ?? "YouTube"),
        avatarUrl: thumbs.default?.url ?? null,
        channelId: String(channel.id ?? ""),
        samplePostCount: 0,
      };
    },
  };
}

export function getOAuthAdapter(platform: Platform): OAuthAdapter {
  if (!platformHasLiveCredentials(platform)) return mockAdapter(platform);
  switch (platform) {
    case "threads":
      return liveThreads();
    case "x":
      return liveX();
    case "linkedin":
      return liveLinkedIn();
    case "instagram":
      return liveMeta("instagram");
    case "facebook":
      return liveMeta("facebook");
    case "tiktok":
      return liveTikTok();
    case "youtube":
      return liveYouTube();
    default:
      return mockAdapter(platform);
  }
}

export function explainRejection(platform: Platform, profile: ConnectProfile): string | null {
  return accountRejectionReason(platform, profile);
}
