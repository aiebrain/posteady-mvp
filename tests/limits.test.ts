import { describe, expect, it } from "vitest";
import { validatePlatformContent, xPostCreditCost } from "@/lib/limits";
import { validateMediaUpload } from "@/lib/media-limits";
import { transition } from "@/lib/publish-state";
import { dateKeyInTimeZone, zonedLocalToUtc } from "@/lib/time";

const text = (length: number) => "가".repeat(length);

describe("platform limits", () => {
  it("blocks X over 280 characters, extra cashtags, and oversized gifs", () => {
    const issues = validatePlatformContent({
      platform: "x",
      text: `${text(281)} $AAA $BBB`,
      media: [{ id: "g", mimeType: "image/gif", bytes: 16 * 1024 * 1024 }],
    });
    expect(issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(["x_text", "x_cashtag", "x_gif_size"]));
  });

  it("blocks Threads video topic tag together with a hashtag", () => {
    const issues = validatePlatformContent({
      platform: "threads",
      text: "새 영상 #브랜드",
      topicTag: "일상",
      media: [{ id: "v", mimeType: "video/mp4", bytes: 1000, durationSec: 10 }],
    });
    expect(issues.some((issue) => issue.code === "threads_topic_hash")).toBe(true);
  });

  it("blocks Instagram stories over one minute and Facebook gifs over 8MB", () => {
    expect(validatePlatformContent({
      platform: "instagram",
      text: "스토리",
      postType: "story",
      media: [{ id: "v", mimeType: "video/mp4", bytes: 1000, durationSec: 61 }],
    }).some((issue) => issue.code === "ig_story_video")).toBe(true);
    expect(validatePlatformContent({
      platform: "facebook",
      text: "gif",
      media: [{ id: "g", mimeType: "image/gif", bytes: 9 * 1024 * 1024 }],
    }).some((issue) => issue.code === "fb_gif")).toBe(true);
  });

  it("charges more credits when an X post contains a link", () => {
    expect(xPostCreditCost("그냥 글")).toBe(2);
    expect(xPostCreditCost("링크 https://posteady.example")).toBe(20);
  });

  it("rejects over-limit uploads and unknown formats", () => {
    expect(validateMediaUpload("image/jpeg", 9 * 1024 * 1024)).toMatch(/8MB/);
    expect(validateMediaUpload("image/png", 21 * 1024 * 1024)).toMatch(/20MB/);
    expect(validateMediaUpload("application/pdf", 100)).toMatch(/지원하지 않는/);
    expect(validateMediaUpload("video/mp4", 1024)).toBeNull();
  });
});

describe("time and publish transitions", () => {
  it("stores Seoul wall time as UTC", () => {
    const utc = zonedLocalToUtc("2026-12-22T00:00", "Asia/Seoul");
    expect(utc.toISOString()).toBe("2026-12-21T15:00:00.000Z");
    expect(dateKeyInTimeZone("2026-12-21T15:00:00.000Z", "Asia/Seoul")).toBe("2026-12-22");
  });

  it("follows the publish state machine and rejects illegal jumps", () => {
    expect(transition("draft", "schedule")).toBe("scheduled");
    expect(transition("scheduled", "due")).toBe("queued");
    expect(transition("queued", "start")).toBe("processing");
    expect(transition("processing", "success")).toBe("published");
    expect(transition("processing", "fail")).toBe("failed");
    expect(transition("failed", "reschedule")).toBe("scheduled");
    expect(transition("processing", "unclear")).toBe("unknown");
    expect(transition("unknown", "mark_check")).toBe("needs_check");
    expect(() => transition("published", "fail")).toThrow(/허용되지 않은/);
  });
});
