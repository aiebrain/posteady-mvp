import { sql } from "@/lib/db";
import { MemoryRepository } from "@/server/repository/memory";
import { emptyData, type AppData } from "@/server/repository/types";

const DOC_ID = "main";

export function mergeDocument(raw: unknown): AppData {
  const base = emptyData();
  let parsed: Partial<AppData> = {};
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw) as Partial<AppData>;
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object") {
    parsed = raw as Partial<AppData>;
  }
  const merged = { ...base, ...parsed } as AppData;
  (Object.keys(base) as (keyof AppData)[]).forEach((key) => {
    if (merged[key] == null) merged[key] = base[key] as never;
  });
  return merged;
}

export async function loadDocument(): Promise<AppData> {
  const rows = await sql<{ data: unknown }>("select data from app_document where id = $1", [DOC_ID]);
  return mergeDocument(rows[0]?.data);
}

export async function saveDocument(data: AppData): Promise<void> {
  await sql(
    `insert into app_document (id, data) values ($1, $2::jsonb)
     on conflict (id) do update set data = excluded.data, updated_at = now()`,
    [DOC_ID, JSON.stringify(data)],
  );
  // Drop any encryption key written by older builds. The key lives in
  // TOKEN_ENCRYPTION_KEY or in process memory, never in this table.
  await sql("delete from app_secret where id = $1", ["token_key"]);
}

/** Demo workspace stored in Postgres, or in local PGlite when DATABASE_URL is unset. */
export class DbRepository extends MemoryRepository {
  private hydrating: Promise<void> | null = null;

  constructor() {
    super(emptyData());
  }

  private hydrate(): Promise<void> {
    if (!this.hydrating) {
      this.hydrating = loadDocument()
        .then((data) => {
          this.data = data;
        })
        .catch((error: unknown) => {
          this.hydrating = null;
          throw error;
        });
    }
    return this.hydrating;
  }

  override async transaction<T>(fn: (data: AppData) => Promise<T> | T): Promise<T> {
    await this.hydrate();
    return super.transaction(fn);
  }

  protected override async afterCommit(): Promise<void> {
    await saveDocument(this.data);
  }
}
