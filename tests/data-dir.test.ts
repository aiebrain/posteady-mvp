import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { dataDir, resetDataDirCache, resolveWritableDir } from "@/server/data-dir";

describe("demo data directory", () => {
  const scratch: string[] = [];

  afterEach(() => {
    delete process.env.POSTEADY_DATA_DIR;
    resetDataDirCache();
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("skips a candidate that cannot be created and uses the next writable directory", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "posteady-data-"));
    scratch.push(root);
    const blocker = path.join(root, "not-a-directory");
    writeFileSync(blocker, "x");
    const fallback = path.join(root, "fallback");
    expect(resolveWritableDir([path.join(blocker, "child"), fallback])).toBe(fallback);
  });

  it("uses POSTEADY_DATA_DIR when that directory is writable", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "posteady-override-"));
    scratch.push(root);
    const override = path.join(root, "custom");
    process.env.POSTEADY_DATA_DIR = override;
    resetDataDirCache();
    expect(dataDir()).toBe(override);
  });
});