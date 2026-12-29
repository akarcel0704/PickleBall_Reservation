import { adminSignOutPath, requireAdminPageUser } from "@/app/admin-auth";
import { isAuthorizedRole } from "@/app/admin-authorization";
import { AdminDashboard } from "@/app/admin/admin-dashboard";

export const dynamic = "force-dynamic";

export default async function SuperAdminPage() {
  const user = await requireAdminPageUser("/admin/super-admin");
  if (!user || !isAuthorizedRole(user, "super-admin")) return <p className="p-8">This account is not authorized.</p>;
  return <AdminDashboard adminName={user.displayName} adminEmail={user.email} signOutPath={adminSignOutPath()} view="super-admin" />;
}
