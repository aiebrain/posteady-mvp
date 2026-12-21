import type { PostStatus } from "@/lib/publish-state";

export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: "임시 저장",
  pending_approval: "승인 대기",
  scheduled: "예약됨",
  queued: "발행 대기",
  processing: "발행 중",
  published: "게시됨",
  sent_to_inbox: "인박스 전송",
  failed: "실패",
  needs_check: "확인 필요",
  canceled: "취소됨",
  unknown: "결과 불명",
};

export const PURPOSE_LABEL = {
  create_and_publish: "만들고 게시까지",
  schedule_only: "예약·게시만",
  create_only: "만들기만",
} as const;
