import crypto from "node:crypto";
import { cookies } from "next/headers";
import { ensureSession } from "./db";

export const SESSION_COOKIE = "sid";
const SESSION_RE = /^[a-zA-Z0-9-]{8,64}$/;

export async function ensureSessionId(): Promise<{ id: string; fresh: boolean }> {
  const store = await cookies();
  const existing = store.get(SESSION_COOKIE)?.value;
  if (existing && SESSION_RE.test(existing)) {
    ensureSession(existing);
    return { id: existing, fresh: false };
  }
  const id = crypto.randomUUID();
  ensureSession(id);
  store.set(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return { id, fresh: true };
}

export async function rotateSessionId(): Promise<string> {
  const store = await cookies();
  const id = crypto.randomUUID();
  ensureSession(id);
  store.set(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return id;
}
