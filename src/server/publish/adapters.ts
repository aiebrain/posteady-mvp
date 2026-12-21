import { ASYNC_PLATFORMS, type Platform } from "@/lib/platforms";
import type { PostRecord, SocialAccountRecord } from "@/server/repository/types";

export class PlatformPublishError extends Error {
  readonly code: "FAILED" | "UNKNOWN";

  constructor(message: string, code: "FAILED" | "UNKNOWN" = "FAILED") {
    super(message);
    this.name = "PlatformPublishError";
    this.code = code;
  }
}

export interface PublishResult {
  status: "published" | "sent_to_inbox" | "unknown" | "pending";
  platformPostId?: string;
  url?: string;
  containerId?: string;
}

export interface PublishInput {
  post: PostRecord;
  account: SocialAccountRecord;
}

export interface PlatformPublisher {
  platform: Platform;
  mode: "sync" | "async";
  publish(input: PublishInput): Promise<PublishResult>;
  poll?(input: PublishInput & { containerId: string }): Promise<PublishResult>;
}

interface Trace {
  postId: string;
  op: "publish" | "poll";
  platform: Platform;
}

const trace: Trace[] = [];

export function resetPublisherTrace(): void {
  trace.length = 0;
}

export function publisherTrace(): Trace[] {
  return [...trace];
}

function note(entry: Trace) {
  if (process.env.VITEST || process.env.NODE_ENV === "test") trace.push(entry);
}

function interpret(post: PostRecord, platform: Platform, op: "publish" | "poll"): PublishResult {
  const text = post.body ?? "";
  const fail = /\[\[fail:([^\]]+)\]\]/.exec(text);
  if (fail) throw new PlatformPublishError(fail[1] || "발행에 실패했습니다.", "FAILED");
  if (text.includes("[[unknown]]")) {
    return { status: "unknown" };
  }
  if (text.includes("[[inbox]]") && platform === "tiktok") {
    return { status: "sent_to_inbox", platformPostId: `inbox_${post.id.slice(0, 8)}` };
  }
  if (op === "publish" && ASYNC_PLATFORMS.has(platform)) {
    return { status: "pending", containerId: `cnt_${post.id.slice(0, 8)}` };
  }
  return {
    status: "published",
    platformPostId: `${platform}_${post.id.slice(0, 8)}`,
    url: `https://social.example/${platform}/${post.id.slice(0, 8)}`,
  };
}

export function getPublisher(platform: Platform): PlatformPublisher {
  const mode = ASYNC_PLATFORMS.has(platform) ? "async" : "sync";
  return {
    platform,
    mode,
    async publish(input) {
      note({ postId: input.post.id, op: "publish", platform });
      return interpret(input.post, platform, "publish");
    },
    async poll(input) {
      note({ postId: input.post.id, op: "poll", platform });
      return interpret(input.post, platform, "poll");
    },
  };
}
