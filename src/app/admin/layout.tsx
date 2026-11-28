import { AdminShell } from "@/components/admin/admin-shell";
import { requireAuth } from "@/lib/auth/require-auth";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireAuth();

  return <AdminShell user={user}>{children}</AdminShell>;
}
