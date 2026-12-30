import { spawn } from "child_process";
import { realpathSync, readFileSync } from "fs";
import { mkdtemp, readFile, rm } from "fs/promises";
import os from "os";
import path from "path";
import { assertSampleMp4, validateMediaBytes } from "@/lib/media-bytes";

const mediaDir = path.resolve(process.cwd(), "src/server/media");
const fallbackPath = path.resolve(mediaDir, "demo-reel.mp4");

function readBundledSample(): Buffer {
  const real = realpathSync(fallbackPath);
  const relative = path.relative(mediaDir, real);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("샘플 영상 경로가 미디어 디렉터리를 벗어납니다.");
  }
  const bytes = readFileSync(real);
  assertSampleMp4(bytes);
  return bytes;
}

function acceptableRender(bytes: Buffer): boolean {
  try {
    const sniffed = validateMediaBytes("video/mp4", bytes);
    return sniffed.durationSec != null && sniffed.durationSec > 0 && sniffed.durationSec <= 5 && bytes.length <= 2 * 1024 * 1024;
  } catch {
    return false;
  }
}

export async function renderReelMp4(): Promise<{ bytes: Buffer; width: number; height: number; renderer: "ffmpeg" | "demo" }> {
  try {
    const dir = await mkdtemp(path.join(os.tmpdir(), "posteady-reel-"));
    const file = path.join(dir, "reel.mp4");
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        "ffmpeg",
        ["-y", "-f", "lavfi", "-i", "color=c=0x0f6e56:s=1080x1920:d=0.2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file],
        { stdio: "ignore" },
      );
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`))));
    });
    const bytes = await readFile(file);
    await rm(dir, { recursive: true, force: true });
    if (!acceptableRender(bytes)) throw new Error("생성된 영상이 검사에 통과하지 못했습니다.");
    return { bytes, width: 1080, height: 1920, renderer: "ffmpeg" };
  } catch {
    try {
      const bytes = readBundledSample();
      return { bytes, width: 1080, height: 1920, renderer: "demo" };
    } catch {
      throw new Error("샘플 영상을 확인하지 못했습니다. MP4 형식, 길이, 크기를 다시 검사해 주세요.");
    }
  }
}
