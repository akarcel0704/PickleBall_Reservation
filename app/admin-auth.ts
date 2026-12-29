import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import type { AuthenticatedUser } from "@/app/authenticated-user";

const SESSION_COOKIE = "paddle_bay_admin_session";
const SESSION_MAX_AGE = 60 * 60 * 8;
type AdminRole = "owner" | "super-admin";

function decodeBase64Url(value: string) { try { const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="); return new TextDecoder().decode(Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0))); } catch { return null; } }
function encodeBase64UrlBytes(bytes: Uint8Array) { let binary = ""; bytes.forEach((byte) => { binary += String.fromCharCode(byte); }); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function encodeBase64Url(value: string) { return encodeBase64UrlBytes(new TextEncoder().encode(value)); }
async function sign(value: string, secret: string) { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)); return encodeBase64UrlBytes(new Uint8Array(signature)); }
export async function createAdminSession(role: AdminRole, username: string) { const secret = env.ADMIN_SESSION_SECRET?.trim(); if (!secret) return null; const payload = encodeBase64Url(JSON.stringify({ role, username, expiresAt: Date.now() + SESSION_MAX_AGE * 1000 })); return `${payload}.${await sign(payload, secret)}`; }
function readCookie(cookieHeader: string, name: string) { return cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? null; }
async function readSession(): Promise<{ role: AdminRole; username: string } | null> { const secret = env.ADMIN_SESSION_SECRET?.trim(); if (!secret) return null; const token = readCookie((await headers()).get("cookie") ?? "", SESSION_COOKIE); if (!token) return null; const [payload, signature] = token.split("."); if (!payload || !signature || signature !== await sign(payload, secret)) return null; const decoded = decodeBase64Url(payload); if (!decoded) return null; try { const parsed = JSON.parse(decoded) as { role?: AdminRole; username?: string; expiresAt?: number }; if ((parsed.role !== "owner" && parsed.role !== "super-admin") || !parsed.username || !parsed.expiresAt || parsed.expiresAt < Date.now()) return null; return { role: parsed.role, username: parsed.username }; } catch { return null; } }
export function sessionCookieName() { return SESSION_COOKIE; }
export function sessionMaxAge() { return SESSION_MAX_AGE; }

export async function getAdminUser(): Promise<AuthenticatedUser | null> {
  const session = await readSession();
  if (!session) return null;
  return { userId: `admin:${session.role}:${session.username}`, displayName: session.username, email: session.username, fullName: session.username, role: session.role };
}

export async function requireAdminPageUser(
  returnTo: string,
): Promise<AuthenticatedUser | null> {
  const user = await getAdminUser();
  if (user) return user;
  const { redirect } = await import("next/navigation");
  redirect(returnTo === "/admin" ? "/admin/login" : `/admin/login?return_to=${encodeURIComponent(returnTo)}`);
}

export function adminSignOutPath() {
  return "/admin/logout";
}
