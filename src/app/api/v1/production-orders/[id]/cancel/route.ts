import { NextResponse } from "next/server";
import { verifyApiStaff } from "@/lib/api-auth";
import {
  NO_STORE_HEADERS,
  isValidUuid,
  verifyRequestOrigin,
} from "@/lib/api-security";
import { CACHE_TAGS, invalidateTags } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(
  request: Request,
  { params }: RouteContext
) {
  const auth = await verifyApiStaff();

  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, message: auth.message },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  const originError = verifyRequestOrigin(request);
  if (originError) {
    return originError;
  }

  try {
    const { id } = await params;

    if (!isValidUuid(id)) {
      return NextResponse.json(
        { success: false, message: "ID production order tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data, error } = await supabaseAdmin.rpc(
      "cancel_production_order",
      {
        p_order_id: id,
        p_cancelled_by: auth.profile.id,
      }
    );

    if (error) {
      console.error("[POST cancel-production-order RPC]", error);
      const msg = error.message.toUpperCase();

      if (msg.includes("PRODUCTION_ORDER_NOT_FOUND")) {
        return NextResponse.json(
          { success: false, message: "Production order tidak ditemukan." },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      if (msg.includes("INVALID_PRODUCTION_ORDER_STATUS")) {
        return NextResponse.json(
          {
            success: false,
            message: "Hanya order berstatus Planned yang dapat dibatalkan.",
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      if (
        error.code === "42883" ||
        error.code === "PGRST202" ||
        msg.includes("CANCEL_PRODUCTION_ORDER")
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Fungsi database cancel_production_order belum tersedia. Terapkan migrasi 017 terlebih dahulu.",
          },
          { status: 501, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { success: false, message: "Gagal membatalkan production order." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!data?.already_cancelled) {
      invalidateTags(CACHE_TAGS.productionOrders);
    }

    return NextResponse.json(
      {
        success: true,
        message: data?.already_cancelled
          ? "Production order ini sudah dibatalkan sebelumnya."
          : "Production order berhasil dibatalkan.",
        data,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[POST cancel-production-order] Unexpected error:", error);
    return NextResponse.json(
      { success: false, message: "Terjadi kesalahan internal." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
