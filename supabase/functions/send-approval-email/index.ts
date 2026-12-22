
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { userId } = await req.json();

    if (typeof userId !== "string") {
      return new Response(
        JSON.stringify({ success: false, message: "User ID tidak valid." }),
        { status: 400, headers: corsHeaders },
      );
    }

    // Ambil email dari Supabase Auth
    const { data: authData, error: authError } =
      await supabase.auth.admin.getUserById(userId);

    if (authError || !authData.user?.email) {
      throw new Error("Email pengguna tidak ditemukan.");
    }

    // Ambil nama pengguna
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", userId)
      .single();

    if (profileError) {
      throw new Error("Profil pengguna tidak ditemukan.");
    }

    const name = profile.full_name || "Pengguna PantryOven";
    const email = authData.user.email;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: Deno.env.get("EMAIL_FROM"),
        to: [email],
        subject: "Akun PantryOven Anda Telah Diaktifkan",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: auto; color: #49372d;">
            <h2>Selamat datang di PantryOven!</h2>
            <p>Halo ${escapeHtml(name)},</p>
            <p>Akun PantryOven Anda telah berhasil diaktifkan oleh administrator.</p>
            <p>Sekarang Anda sudah dapat masuk dan menggunakan aplikasi PantryOven.</p>
            <p style="margin: 28px 0;">
              <a href="https://smart-inventory-pantry-oven.vercel.app/login"
                style="background: #795b45; color: white; padding: 12px 22px; text-decoration: none; border-radius: 8px;">
                Login ke PantryOven
              </a>
            </p>
            <p>Terima kasih,<br><strong>Tim PantryOven</strong></p>
          </div>
        `,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Gagal mengirim email.");
    }

    return new Response(
      JSON.stringify({ success: true, message: "Email berhasil dikirim." }),
      { status: 200, headers: corsHeaders },
    );
  } catch (error) {
    console.error("Approval email error:", error);

    return new Response(
      JSON.stringify({
        success: false,
        message: error instanceof Error ? error.message : "Terjadi kesalahan.",
      }),
      { status: 500, headers: corsHeaders },
    );
  }
});

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]!);
}
