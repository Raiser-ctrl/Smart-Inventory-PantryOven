import Link from "next/link";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";

export default function UnauthorizedPage() {
  return (
    <AuthShell
      illustration="unauthorized"
      title="Akses terbatas"
      description="Akun kamu tidak memiliki izin untuk membuka halaman ini."
    >
      <div className="space-y-3">
        <Button asChild className="po-button min-h-11 w-full">
          <Link href="/dashboard">Kembali ke Dashboard</Link>
        </Button>

        <Button
          asChild
          variant="outline"
          className="h-11 w-full rounded-[14px] border-[#DCE5D5] bg-white text-[#343B32] hover:bg-[#f5eee5] hover:text-[#343B32]"
        >
          <Link href="/login">Halaman Masuk</Link>
        </Button>
      </div>
    </AuthShell>
  );
}
