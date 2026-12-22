
import { requireApprovedUser } from "@/lib/auth";
import { ProfileForm } from "@/components/profile/profile-form";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  // Allow active authenticated users only
  const profile = await requireApprovedUser();

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-[#343B32] sm:space-y-6">
      {/* Page heading */}
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          My Profile
        </h1>

        <p className="mt-1.5 max-w-xl text-sm leading-6 text-[#5F705B]">
          Kelola informasi pribadi dan identitas akun PantryOven kamu.
        </p>
      </header>

      {/* Profile information */}
      <ProfileForm
        initialName={profile.full_name}
        role={profile.role}
      />
    </div>
  );
}
