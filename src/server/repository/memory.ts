import { emptyData, type AppData } from "@/server/repository/types";

export class MemoryRepository {
  data: AppData;
  private mutex: Promise<void> = Promise.resolve();

  constructor(data?: AppData) {
    this.data = data ?? emptyData();
  }

  protected async afterCommit(): Promise<void> {}

  /**
   * Serializes mutations so concurrent credit charges cannot oversell a balance.
   * The callback sees the live data. A thrown error rolls the snapshot back.
   */
  async transaction<T>(fn: (data: AppData) => Promise<T> | T): Promise<T> {
    const previous = this.mutex;
    let release: () => void = () => undefined;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const snapshot = structuredClone(this.data);
    try {
      const result = await fn(this.data);
      if (JSON.stringify(this.data) !== JSON.stringify(snapshot)) {
        await this.afterCommit();
      }
      return result;
    } catch (error) {
      this.data = snapshot;
      throw error;
    } finally {
      release();
    }
  }
}
