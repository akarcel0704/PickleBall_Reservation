import type { AuthenticatedUser } from "@/app/authenticated-user";

export function isAuthorizedAdmin(user: AuthenticatedUser) {
  return user.role === "owner" || user.role === "super-admin";
}

export function isAuthorizedRole(user: AuthenticatedUser, role: "owner" | "super-admin") { return user.role === role; }
