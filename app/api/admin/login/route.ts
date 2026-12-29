import { env } from "cloudflare:workers";
import { createAdminSession, sessionCookieName, sessionMaxAge } from "@/app/admin-auth";

type AdminRole = "owner" | "super-admin";
async function sameSecret(left: string, right: string) { const [leftHash, rightHash] = await Promise.all([crypto.subtle.digest("SHA-256", new TextEncoder().encode(left)), crypto.subtle.digest("SHA-256", new TextEncoder().encode(right))]); const a = new Uint8Array(leftHash); const b = new Uint8Array(rightHash); let difference = a.length ^ b.length; for (let index = 0; index < Math.max(a.length, b.length); index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0); return difference === 0; }
function safeReturnTo(value: unknown, role: AdminRole) { const fallback = role === "super-admin" ? "/admin/super-admin" : "/admin"; return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : fallback; }
export async function POST(request: Request) {
  let payload: { username?: string; password?: string; returnTo?: string };
  try { payload = await request.json(); } catch { return Response.json({ error: "Invalid login request." }, { status: 400 }); }
  const username = payload.username?.trim() ?? ""; const password = payload.password ?? ""; const requestedRole: AdminRole | null = payload.returnTo ? (payload.returnTo.startsWith("/admin/super-admin") ? "super-admin" : "owner") : null;
  const credentials = [{ role: "owner" as const, username: env.ADMIN_LOGIN_USERNAME?.trim(), password: env.ADMIN_LOGIN_PASSWORD }, { role: "super-admin" as const, username: env.SUPER_ADMIN_LOGIN_USERNAME?.trim(), password: env.SUPER_ADMIN_LOGIN_PASSWORD }];
  let matchedRole: AdminRole | null = null;
  for (const credential of credentials) if (credential.username && credential.password && username === credential.username && await sameSecret(password, credential.password)) matchedRole = credential.role;
  if (!matchedRole || (requestedRole && matchedRole !== requestedRole)) return Response.json({ error: "The username or password is incorrect for this dashboard." }, { status: 401 });
  const token = await createAdminSession(matchedRole, username);
  if (!token) return Response.json({ error: "Admin login is not configured yet." }, { status: 503 });
  const redirectTo = payload.returnTo ? safeReturnTo(payload.returnTo, matchedRole) : matchedRole === "super-admin" ? "/admin/super-admin" : "/admin";
  return Response.json({ redirectTo }, { headers: { "Set-Cookie": `${sessionCookieName()}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sessionMaxAge()}` } });
}
