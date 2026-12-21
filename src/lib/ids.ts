import { randomBytes, randomUUID } from "crypto";

export function uid(): string {
  return randomUUID();
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
