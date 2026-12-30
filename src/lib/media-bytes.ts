import { ApiError } from "@/lib/errors";
import { validateMediaUpload } from "@/lib/media-limits";

/** Longest video any supported network accepts (LinkedIn). */
export const MAX_VIDEO_DURATION_SEC = 30 * 60;
/** Bundled sample reel must stay a tiny generated clip. */
export const MAX_SAMPLE_VIDEO_BYTES = 64 * 1024;
export const MAX_SAMPLE_VIDEO_DURATION_SEC = 5;

const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

export interface InspectedMedia {
  mimeType: string;
  durationSec: number | null;
}

function ascii(bytes: Buffer, start: number, end: number): string {
  if (start < 0 || end > bytes.length || start > end) return "";
  return bytes.toString("latin1", start, end);
}

function isIsoBmff(bytes: Buffer): boolean {
  return bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp";
}

function majorBrand(bytes: Buffer): string {
  return ascii(bytes, 8, 12);
}

function sniffIsoBmff(bytes: Buffer): "video/mp4" | "video/quicktime" {
  const major = majorBrand(bytes);
  if (major === "qt  ") return "video/quicktime";
  const boxSize = bytes.readUInt32BE(0);
  const end = Math.min(bytes.length, boxSize);
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (ascii(bytes, offset, offset + 4) === "qt  ") return "video/quicktime";
  }
  return "video/mp4";
}

function readMvhd(bytes: Buffer, start: number, end: number): number | null {
  if (start >= end) return null;
  const version = bytes[start] ?? 0;
  if (version === 0) {
    if (start + 20 > end) return null;
    const timescale = bytes.readUInt32BE(start + 12);
    const duration = bytes.readUInt32BE(start + 16);
    if (timescale === 0) return null;
    return duration / timescale;
  }
  if (version === 1) {
    if (start + 32 > end) return null;
    const timescale = bytes.readUInt32BE(start + 20);
    const duration = Number(bytes.readBigUInt64BE(start + 24));
    if (timescale === 0) return null;
    return duration / timescale;
  }
  return null;
}

const MP4_CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

export function mp4DurationSec(bytes: Buffer): number | null {
  let durationSec: number | null = null;
  const walk = (start: number, end: number) => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = bytes.readUInt32BE(offset);
      const type = ascii(bytes, offset + 4, offset + 8);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return;
        const large = bytes.readBigUInt64BE(offset + 8);
        if (large <= BigInt(header) || large > BigInt(end - offset)) return;
        size = Number(large);
        header = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (!Number.isFinite(size) || size < header || offset + size > end) return;
      const bodyStart = offset + header;
      const bodyEnd = offset + size;
      if (type === "mvhd") durationSec = readMvhd(bytes, bodyStart, bodyEnd);
      else if (MP4_CONTAINERS.has(type)) walk(bodyStart, bodyEnd);
      offset += size;
    }
  };
  walk(0, bytes.length);
  return durationSec;
}

export function sniffMedia(bytes: Buffer): InspectedMedia | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", durationSec: null };
  }
  if (bytes.length >= 8 && ascii(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") {
    return { mimeType: "image/png", durationSec: null };
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
    return { mimeType: "image/gif", durationSec: null };
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return { mimeType: "image/webp", durationSec: null };
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mimeType: "video/webm", durationSec: null };
  }
  if (isIsoBmff(bytes)) {
    return { mimeType: sniffIsoBmff(bytes), durationSec: mp4DurationSec(bytes) };
  }
  return null;
}

function canonicalMime(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
}

function sameFamily(declared: string, sniffed: string): boolean {
  if (declared === sniffed) return true;
  const video = declared === "video/mp4" || declared === "video/quicktime";
  const sniffedVideo = sniffed === "video/mp4" || sniffed === "video/quicktime";
  return video && sniffedVideo;
}

export function validateMediaBytes(declaredMime: string, bytes: Buffer): InspectedMedia {
  const sniffed = sniffMedia(bytes);
  if (!sniffed) {
    throw new ApiError(422, "VALIDATION_ERROR", "파일 내용이 허용된 이미지 또는 영상이 아닙니다.");
  }
  const declared = canonicalMime(declaredMime);
  if (!sameFamily(declared, sniffed.mimeType)) {
    throw new ApiError(422, "VALIDATION_ERROR", "파일 내용이 선언한 형식과 다릅니다.");
  }
  const problem = validateMediaUpload(sniffed.mimeType, bytes.length);
  if (problem) throw new ApiError(422, "VALIDATION_ERROR", problem);
  if (VIDEO_TYPES.has(sniffed.mimeType)) {
    if (sniffed.mimeType !== "video/webm") {
      if (sniffed.durationSec == null || !Number.isFinite(sniffed.durationSec) || sniffed.durationSec <= 0) {
        throw new ApiError(422, "VALIDATION_ERROR", "영상 길이를 확인할 수 없습니다.");
      }
      if (sniffed.durationSec > MAX_VIDEO_DURATION_SEC) {
        throw new ApiError(422, "VALIDATION_ERROR", "영상은 30분까지 올릴 수 있습니다.");
      }
    }
  }
  return sniffed;
}

/** Reject the bundled reel unless it is a tiny, well-formed MP4. */
export function assertSampleMp4(bytes: Buffer): InspectedMedia {
  if (bytes.length > MAX_SAMPLE_VIDEO_BYTES) {
    throw new ApiError(422, "VALIDATION_ERROR", "샘플 영상이 허용된 크기보다 큽니다.");
  }
  const sniffed = validateMediaBytes("video/mp4", bytes);
  if (sniffed.mimeType !== "video/mp4" || sniffed.durationSec == null || sniffed.durationSec > MAX_SAMPLE_VIDEO_DURATION_SEC) {
    throw new ApiError(422, "VALIDATION_ERROR", "샘플 영상 형식이 올바르지 않습니다.");
  }
  return sniffed;
}

export function assertSafeStorageKey(key: string): string {
  if (
    !key ||
    key.length > 240 ||
    key.includes("\0") ||
    key.includes("\\") ||
    key.startsWith("/") ||
    key.split("/").some((part) => part === "" || part === "." || part === "..")
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "파일 경로가 올바르지 않습니다.");
  }
  return key;
}

export function safeFileName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop()?.replace(/\0/g, "") ?? "";
  const cleaned = base.replace(/^\.+/, "").trim().slice(0, 120);
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  return cleaned;
}
