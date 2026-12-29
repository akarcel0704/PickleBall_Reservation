import { sessionCookieName } from "@/app/admin-auth";
export async function GET(request: Request) { return Response.redirect(new URL("/admin/login", request.url), { headers: { "Set-Cookie": `${sessionCookieName()}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } }); }
