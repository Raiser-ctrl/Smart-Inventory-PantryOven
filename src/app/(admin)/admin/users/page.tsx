import { requireAdmin } from "@/lib/auth";
import { UserManagementTable } from "@/components/admin/user-management-table";

export const dynamic = "force-dynamic";

export default async function UserManagementPage() {
  // Verify that the current user is an active administrator
  const profile = await requireAdmin();

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl text-[#343B32]">
      <UserManagementTable currentUserId={profile.id} />
    </div>
  );
}