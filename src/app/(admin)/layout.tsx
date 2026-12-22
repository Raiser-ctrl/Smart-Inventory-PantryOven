import type { ReactNode } from "react";
import { cookies } from "next/headers";

import { requireApprovedUser } from "@/lib/auth";
import { PO_SIDEBAR_PINNED_COOKIE } from "@/lib/preference-cookies";
import { AdminShell } from "@/components/navigation/admin-shell";
import BreadyCopilot from "@/components/bready/BreadyCopilot";

type AdminLayoutProps = {
  children: ReactNode;
};

export default async function AdminLayout({
  children,
}: AdminLayoutProps) {
  const [profile, cookieStore] = await Promise.all([
    requireApprovedUser(),
    cookies(),
  ]);

  const initialSidebarPinned =
    cookieStore.get(PO_SIDEBAR_PINNED_COOKIE)?.value === "true";

  return (
    <AdminShell
      role={profile.role}
      fullName={profile.full_name}
      initialSidebarPinned={initialSidebarPinned}
    >
      {children}
      <BreadyCopilot />
    </AdminShell>
  );
}