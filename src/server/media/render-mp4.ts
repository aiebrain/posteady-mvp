import { spawn } from "child_process";
import { mkdtemp, readFile, rm } from "fs/promises";
import { readFileSync } from "fs";
import os from "os";
import path from "path";

const fallbackPath = path.join(process.cwd(), "src/server/media/demo-reel.mp4");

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
    if (bytes.subarray(4, 8).toString() !== "ftyp") throw new Error("mp4");
    return { bytes, width: 1080, height: 1920, renderer: "ffmpeg" };
  } catch {
    const bytes = readFileSync(fallbackPath);
    return { bytes, width: 1080, height: 1920, renderer: "demo" };
  }
}
