import path from "path";
import { dataDir } from "@/server/data-dir";
import { FileRepository } from "@/server/repository/file";
import { MemoryRepository } from "@/server/repository/memory";

export type Repository = MemoryRepository;

const globalStore = globalThis as unknown as { __posteadyRepo?: Repository; __posteadyTestRepo?: Repository | null };

export function getRepository(): Repository {
  if (globalStore.__posteadyTestRepo) return globalStore.__posteadyTestRepo;
  if (!globalStore.__posteadyRepo) {
    const filePath = path.join(dataDir(), "store.json");
    globalStore.__posteadyRepo = new FileRepository(filePath);
  }
  return globalStore.__posteadyRepo;
}

export function setRepositoryForTests(repo: Repository | null): void {
  globalStore.__posteadyTestRepo = repo;
}
