import { afterEach, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { deleteBlob, getBlob, putBlob } from "@/server/blobs";
import { decryptTokenB64, encryptTokenB64, getTokenKey, resetDevTokenKeyCache } from "@/server/crypto/tokens";
import { loadDocument, saveDocument } from "@/server/repository/db";
import { emptyData } from "@/server/repository/types";

describe("demo database store", () => {
  afterEach(() => {
    delete process.env.TOKEN_ENCRYPTION_KEY;
    resetEnvCache();
    resetDevTokenKeyCache();
  });

  it("keeps the workspace document and does not persist the demo encryption key", async () => {
    delete process.env.TOKEN_ENCRYPTION_KEY;
    resetEnvCache();
    resetDevTokenKeyCache();
    const encoded = getTokenKey().toString("base64");
    const secret = encryptTokenB64("demo-token");
    const data = emptyData();
    data.organizations.push({
      id: "org-keep",
      name: "보존되는 조직",
      ownerUserId: "user-keep",
      purpose: "create_and_publish",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await sql(
      "insert into app_secret (id, value) values ('token_key', $1) on conflict (id) do update set value = excluded.value",
      [encoded],
    );
    await saveDocument(data);
    expect(JSON.stringify(data)).not.toContain(encoded);
    expect(await sql("select value from app_secret where id = $1", ["token_key"])).toEqual([]);

    resetDevTokenKeyCache();
    const loaded = await loadDocument();
    expect(loaded.organizations.find((org) => org.id === "org-keep")?.name).toBe("보존되는 조직");
    expect(loaded.users).toEqual([]);
    expect(getTokenKey().toString("base64")).not.toBe(encoded);
    expect(() => decryptTokenB64(secret)).toThrow(expect.objectContaining({ status: 409, code: "ACCOUNT_TOKEN_EXPIRED" }));
  });

  it("stores upload bytes in the database", async () => {
    const key = `media/test-${Date.now()}`;
    const bytes = Buffer.from("demo-bytes");
    await putBlob(key, bytes);
    expect(await getBlob(key)).toEqual(bytes);
    await deleteBlob(key);
    expect(await getBlob(key)).toBeNull();
  });
});