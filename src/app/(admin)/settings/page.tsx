
import { LockKeyhole } from "lucide-react";

import { requireApprovedUser } from "@/lib/auth";
import { PasswordForm } from "@/components/settings/password-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  // Allow active authenticated users only
  await requireApprovedUser();

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-[#343B32] sm:space-y-6">
      {/* Page heading */}
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Settings
        </h1>

        <p className="mt-1.5 max-w-xl text-sm leading-6 text-[#5F705B]">
          Kelola keamanan akun dan pembaruan password PantryOven kamu.
        </p>
      </header>

      {/* Account security */}
      <section className="w-full max-w-2xl overflow-hidden rounded-[26px] border border-white/65 bg-white/55 shadow-[0_10px_36px_rgba(52,59,50,0.06)] backdrop-blur-xl">
        <div className="flex items-center gap-3.5 border-b border-[#8FA58A]/15 px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#edf2e9] text-[#536D50]">
            <LockKeyhole
              aria-hidden="true"
              className="size-5"
            />
          </div>

          <h2 className="text-base font-semibold tracking-tight sm:text-lg">
            Ubah Password
          </h2>
        </div>

        {/* Password management */}
        <div className="min-w-0 px-4 py-5 sm:px-6 sm:py-6">
          <PasswordForm />
        </div>
      </section>
    </div>
  );
}
