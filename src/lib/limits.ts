import type { Platform } from "@/lib/platforms";

export interface MediaRef {
  id: string;
  mimeType: string;
  bytes: number;
  durationSec?: number | null;
}

export interface LimitIssue {
  code: string;
  message: string;
}

const MB = 1024 * 1024;

function lengthOf(text: string): number {
  return [...text].length;
}

export function validatePlatformContent(input: {
  platform: Platform;
  text: string;
  media: MediaRef[];
  postType?: string;
  title?: string;
  topicTag?: string;
}): LimitIssue[] {
  const issues: LimitIssue[] = [];
  const textLen = lengthOf(input.text);
  const images = input.media.filter((item) => item.mimeType.startsWith("image/") && item.mimeType !== "image/gif");
  const gifs = input.media.filter((item) => item.mimeType === "image/gif");
  const videos = input.media.filter((item) => item.mimeType.startsWith("video/"));

  const over = (condition: boolean, code: string, message: string) => {
    if (condition) issues.push({ code, message });
  };

  switch (input.platform) {
    case "threads": {
      over(textLen > 500, "threads_text", `Threads 본문은 500자까지입니다. 현재 ${textLen}자입니다.`);
      over(input.media.length > 20, "threads_media", "Threads 미디어는 최대 20개입니다.");
      over(videos.some((video) => (video.durationSec ?? 0) > 300), "threads_video", "Threads 영상은 5분까지입니다.");
      const hashtag = /#[^\s#]+/.test(input.text);
      over(
        videos.length > 0 && Boolean(input.topicTag) && hashtag,
        "threads_topic_hash",
        "Threads 영상 글에는 주제 태그와 해시태그를 함께 쓸 수 없습니다.",
      );
      break;
    }
    case "x": {
      over(textLen > 280, "x_text", `X 본문은 280자까지입니다. 현재 ${textLen}자입니다.`);
      over(images.length > 20, "x_images", "X 이미지는 최대 20장입니다.");
      over(gifs.length > 1, "x_gif_count", "X GIF는 1개만 첨부할 수 있습니다.");
      over(gifs.some((gif) => gif.bytes > 15 * MB), "x_gif_size", "X GIF는 15MB까지입니다.");
      over(videos.some((video) => (video.durationSec ?? 0) > 20 * 60), "x_video", "X 영상은 20분까지입니다.");
      const cashtags = input.text.match(/\$[A-Za-z][A-Za-z0-9]{0,14}/g) ?? [];
      over(cashtags.length > 1, "x_cashtag", "X는 글당 캐시태그 1개만 허용합니다.");
      break;
    }
    case "linkedin": {
      over(textLen > 3000, "linkedin_text", `LinkedIn 본문은 3,000자까지입니다. 현재 ${textLen}자입니다.`);
      over(images.length > 20, "linkedin_images", "LinkedIn 사진은 최대 20장입니다.");
      over(videos.some((video) => (video.durationSec ?? 0) > 30 * 60), "linkedin_video", "LinkedIn 영상은 30분까지입니다.");
      break;
    }
    case "instagram": {
      over(textLen > 2200, "ig_text", `Instagram 캡션은 2,200자까지입니다. 현재 ${textLen}자입니다.`);
      if (input.postType === "story") {
        over(input.media.length !== 1, "ig_story_count", "Instagram 스토리는 이미지 1장 또는 영상 1개만 올릴 수 있습니다.");
        over(videos.some((video) => (video.durationSec ?? 0) > 60), "ig_story_video", "Instagram 스토리 영상은 60초까지입니다.");
      }
      break;
    }
    case "tiktok": {
      const videoMode = videos.length > 0;
      const captionLimit = videoMode ? 2200 : 4000;
      over(
        textLen > captionLimit,
        "tiktok_text",
        videoMode
          ? `TikTok 영상 캡션은 2,200자까지입니다. 현재 ${textLen}자입니다.`
          : `TikTok 사진 캡션은 4,000자까지입니다. 현재 ${textLen}자입니다.`,
      );
      over(images.length + gifs.length > 35, "tiktok_photos", "TikTok 사진은 최대 35장입니다.");
      over(videos.some((video) => (video.durationSec ?? 0) > 10 * 60), "tiktok_video", "TikTok 영상은 10분까지입니다.");
      break;
    }
    case "youtube": {
      const title = input.title ?? "";
      over(lengthOf(title) === 0, "yt_title", "YouTube 제목은 필수입니다.");
      over(lengthOf(title) > 100, "yt_title_len", "YouTube 제목은 100자까지입니다.");
      over(textLen > 5000, "yt_description", `YouTube 설명은 5,000자까지입니다. 현재 ${textLen}자입니다.`);
      over(videos.length === 0, "yt_video_required", "YouTube에는 영상 파일이 필요합니다.");
      break;
    }
    case "facebook": {
      over(gifs.some((gif) => gif.bytes > 8 * MB), "fb_gif", "Facebook GIF는 8MB까지입니다.");
      break;
    }
    default:
      break;
  }

  return issues;
}

export function xPostCreditCost(text: string): number {
  return /https?:\/\/|www\./i.test(text) ? 20 : 2;
}
