const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

const MEDIA_LIMITS: Record<string, number> = {
  "image/jpeg": 8 * MB,
  "image/jpg": 8 * MB,
  "image/png": 20 * MB,
  "image/webp": 20 * MB,
  "image/gif": 15 * MB,
  "video/mp4": 4 * GB,
  "video/quicktime": 4 * GB,
  "video/webm": 4 * GB,
};

export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${Math.round(bytes / GB)}GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)}MB`;
  return `${bytes}B`;
}

export function validateMediaUpload(mimeType: string, bytes: number): string | null {
  const normalized = mimeType.toLowerCase();
  const max = MEDIA_LIMITS[normalized];
  if (!max) {
    return "지원하지 않는 파일 형식입니다. JPEG, PNG, WebP, GIF, MP4, MOV, WebM만 올릴 수 있습니다.";
  }
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "파일 크기가 올바르지 않습니다.";
  }
  if (bytes > 4 * GB) {
    return "파일은 4GB를 넘을 수 없습니다.";
  }
  if (bytes > max) {
    return `${normalized} 파일은 최대 ${formatBytes(max)}까지 올릴 수 있습니다.`;
  }
  return null;
}

export const UPLOAD_URL_TTL_MS = 300 * 1000;
export const UNCONFIRMED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
