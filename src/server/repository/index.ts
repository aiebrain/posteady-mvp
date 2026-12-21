import { DbRepository } from "@/server/repository/db";
import { MemoryRepository } from "@/server/repository/memory";

export type Repository = MemoryRepository;

const globalStore = globalThis as unknown as { __posteadyRepo?: Repository; __posteadyTestRepo?: Repository | null };

export function getRepository(): Repository {
  if (globalStore.__posteadyTestRepo) return globalStore.__posteadyTestRepo;
  if (!globalStore.__posteadyRepo) {
    globalStore.__posteadyRepo = new DbRepository();
  }
  return globalStore.__posteadyRepo;
}

export function setRepositoryForTests(repo: Repository | null): void {
  globalStore.__posteadyTestRepo = repo;
}
