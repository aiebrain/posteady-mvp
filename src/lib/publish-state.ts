export const POST_STATUSES = [
  "draft",
  "pending_approval",
  "scheduled",
  "queued",
  "processing",
  "published",
  "sent_to_inbox",
  "failed",
  "needs_check",
  "canceled",
  "unknown",
] as const;

export type PostStatus = (typeof POST_STATUSES)[number];

export type PublishEvent =
  | "request_approval"
  | "approve"
  | "expire"
  | "schedule"
  | "publish_now"
  | "due"
  | "cancel"
  | "start"
  | "success"
  | "inbox"
  | "fail"
  | "unclear"
  | "mark_check"
  | "confirm_published"
  | "reschedule";

const TRANSITIONS: Record<PostStatus, Partial<Record<PublishEvent, PostStatus>>> = {
  draft: {
    request_approval: "pending_approval",
    schedule: "scheduled",
    publish_now: "queued",
  },
  pending_approval: {
    approve: "scheduled",
    expire: "failed",
  },
  scheduled: {
    due: "queued",
    cancel: "canceled",
  },
  queued: {
    start: "processing",
    cancel: "canceled",
  },
  processing: {
    success: "published",
    inbox: "sent_to_inbox",
    fail: "failed",
    unclear: "unknown",
  },
  failed: {
    reschedule: "scheduled",
  },
  unknown: {
    mark_check: "needs_check",
  },
  needs_check: {
    confirm_published: "published",
    reschedule: "scheduled",
  },
  published: {},
  sent_to_inbox: {},
  canceled: {},
};

export function canTransition(status: PostStatus, event: PublishEvent): boolean {
  return Boolean(TRANSITIONS[status][event]);
}

export function transition(status: PostStatus, event: PublishEvent): PostStatus {
  const next = TRANSITIONS[status][event];
  if (!next) {
    throw new Error(`허용되지 않은 상태 전이입니다. ${status} --${event}-->`);
  }
  return next;
}
