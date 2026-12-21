import { mkdirSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

let cached: string | null = null;

/** Try each directory until one can be created and written. */
export function resolveWritableDir(candidates: string[]): string {
  const errors: string[] = [];
  for (const dir of candidates) {
    const probe = path.join(dir, `.write-probe-${process.pid}`);
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(probe, "ok");
      rmSync(probe, { force: true });
      return dir;
    } catch (error) {
      errors.push(`${dir}: ${error instanceof Error ? error.message : "unwritable"}`);
    }
  }
  throw new Error(`데모 저장 디렉터리를 쓸 수 없습니다.\n${errors.join("\n")}`);
}

/**
 * Directory for the demo file store, token key, uploads, and renders.
 * Prefers `.data` in the app directory, then `POSTEADY_DATA_DIR`, then `/tmp`
 * (or the OS temp dir) so a read-only deploy root still runs in demo mode.
 */
export function dataDir(): string {
  if (cached) return cached;
  const override = process.env.POSTEADY_DATA_DIR?.trim();
  const candidates = [
    override ? path.resolve(override) : "",
    path.join(process.cwd(), ".data"),
    path.join(os.tmpdir(), "posteady"),
  ].filter((dir): dir is string => Boolean(dir));
  cached = resolveWritableDir(candidates);
  return cached;
}

export function resetDataDirCache(): void {
  cached = null;
}
