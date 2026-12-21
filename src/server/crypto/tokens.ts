import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { getEnv } from "@/lib/env";
import { dataDir } from "@/server/data-dir";

const VERSION = 1;

function decodeKey(value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY는 32바이트를 base64로 인코딩한 값이어야 합니다.");
  }
  return key;
}

let devKeyCache: Buffer | null = null;

export function getTokenKey(): Buffer {
  const configured = getEnv().TOKEN_ENCRYPTION_KEY;
  if (configured) return decodeKey(configured);
  if (devKeyCache) return devKeyCache;
  const dir = dataDir();
  const file = path.join(dir, "dev-token.key");
  if (existsSync(file)) {
    devKeyCache = decodeKey(readFileSync(file, "utf8").trim());
    return devKeyCache;
  }
  mkdirSync(dir, { recursive: true });
  const created = randomBytes(32).toString("base64");
  writeFileSync(file, `${created}\n`, { mode: 0o600 });
  devKeyCache = decodeKey(created);
  return devKeyCache;
}

export function resetDevTokenKeyCache(): void {
  devKeyCache = null;
}

/** AES-256-GCM blob: version(1) | iv(12) | tag(16) | ciphertext. */
export function encryptToken(plaintext: string, key: Buffer = getTokenKey()): Buffer {
  if (key.length !== 32) throw new Error("암호화 키 길이가 올바르지 않습니다.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([VERSION]), iv, tag, ciphertext]);
}

export function decryptToken(blob: Buffer, key: Buffer = getTokenKey()): string {
  if (blob.length < 1 + 12 + 16) throw new Error("토큰 암호문이 손상되었습니다.");
  const iv = blob.subarray(1, 13);
  const tag = blob.subarray(13, 29);
  const ciphertext = blob.subarray(29);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function encryptTokenB64(plaintext: string, key?: Buffer): string {
  return encryptToken(plaintext, key).toString("base64");
}

export function decryptTokenB64(payload: string, key?: Buffer): string {
  return decryptToken(Buffer.from(payload, "base64"), key);
}
