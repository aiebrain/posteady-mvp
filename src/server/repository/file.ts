import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "fs";
import path from "path";
import { MemoryRepository } from "@/server/repository/memory";
import { emptyData, type AppData } from "@/server/repository/types";

export class FileRepository extends MemoryRepository {
  constructor(private readonly filePath: string) {
    super(readOrEmpty(filePath));
  }

  protected override async afterCommit(): Promise<void> {
    this.persist();
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.filePath);
  }
}

function readOrEmpty(filePath: string): AppData {
  if (!existsSync(filePath)) return emptyData();
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<AppData>;
    const base = emptyData();
    const merged = { ...base, ...parsed } as AppData;
    (Object.keys(base) as (keyof AppData)[]).forEach((key) => {
      if (merged[key] == null) merged[key] = base[key] as never;
    });
    return merged;
  } catch {
    return emptyData();
  }
}
