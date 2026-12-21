import { sql } from "@/lib/db";
import { assertSafeStorageKey } from "@/lib/media-bytes";

function asBuffer(value: unknown): Buffer | null {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string") {
    if (value.startsWith("\\x")) return Buffer.from(value.slice(2), "hex");
    return Buffer.from(value, "base64");
  }
  return null;
}

export async function putBlob(storageKey: string, bytes: Buffer): Promise<void> {
  assertSafeStorageKey(storageKey);
  await sql(
    `insert into blob_store (storage_key, bytes) values ($1, $2)
     on conflict (storage_key) do update set bytes = excluded.bytes, updated_at = now()`,
    [storageKey, bytes],
  );
}

export async function getBlob(storageKey: string): Promise<Buffer | null> {
  assertSafeStorageKey(storageKey);
  const rows = await sql<{ bytes: unknown }>("select bytes from blob_store where storage_key = $1", [storageKey]);
  return asBuffer(rows[0]?.bytes);
}

export async function deleteBlob(storageKey: string): Promise<void> {
  assertSafeStorageKey(storageKey);
  await sql("delete from blob_store where storage_key = $1", [storageKey]);
}
