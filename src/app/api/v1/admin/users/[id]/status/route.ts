
import { NextRequest, NextResponse } from "next/server";

import { verifyApiAdmin } from "@/lib/api-auth";
import {
  NO_STORE_HEADERS,
  isValidUuid,
  verifyJsonContentType,
  verifyRequestOrigin,
} from "@/lib/api-security";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type TargetStatus = "active" | "suspended";

function failedResponse(message: string, status: number) {
  return NextResponse.json(
    { status: "failed", message },
    { status, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  // Verify admin access
  const auth = await verifyApiAdmin();

  if (!auth.authorized) {
    return failedResponse(auth.message, auth.status);
  }

  const originError = verifyRequestOrigin(request, failedResponse);
  if (originError) {
    return originError;
  }

  const contentTypeError = verifyJsonContentType(request, failedResponse);
  if (contentTypeError) {
    return contentTypeError;
  }

  const { id } = await context.params;

  // Validate user ID
  if (!isValidUuid(id)) {
    return failedResponse("ID pengguna tidak valid.", 400);
  }

  // Prevent admin from modifying their own account
  if (id === auth.profile.id) {
    return failedResponse(
      "Tidak dapat mengubah status akun sendiri.",
      403
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        status: "failed",
        message: "Format JSON tidak valid.",
      },
      { status: 400 }
    );
  }

  // Validate requested status
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    !("status" in body) ||
    (body.status !== "active" &&
      body.status !== "suspended")
  ) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Status harus active atau suspended.",
      },
      { status: 400 }
    );
  }

  const nextStatus: TargetStatus = body.status;

  // Retrieve target user
  const { data: target, error: targetError } =
    await supabaseAdmin
      .from("profiles")
      .select("id, role, status")
      .eq("id", id)
      .single();

  if (targetError || !target) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Pengguna tidak ditemukan.",
      },
      { status: 404 }
    );
  }

  // Protect admin accounts
  if (target.role !== "staff") {
    return NextResponse.json(
      {
        status: "failed",
        message: "Status akun Admin tidak dapat diubah.",
      },
      { status: 403 }
    );
  }

  // Validate current account status
  if (
    target.status !== "pending" &&
    target.status !== "active" &&
    target.status !== "suspended"
  ) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Status akun tidak valid.",
      },
      { status: 409 }
    );
  }

  // Return early when status is unchanged
  if (target.status === nextStatus) {
    return NextResponse.json({
      status: "success",
      message: "Status akun tidak berubah.",
      notificationSent: null,
      data: target,
    });
  }

  // Update only if target state has not changed
  const { data: updated, error: updateError } =
    await supabaseAdmin
      .from("profiles")
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("role", "staff")
      .eq("status", target.status)
      .select("id, full_name, role, status, updated_at")
      .maybeSingle();

  if (updateError) {
    console.error(
      "Failed to update user status:",
      updateError.message
    );

    return NextResponse.json(
      {
        status: "failed",
        message: "Gagal memperbarui status pengguna.",
      },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      {
        status: "failed",
        message:
          "Status akun sudah berubah. Muat ulang daftar pengguna.",
      },
      { status: 409 }
    );
  }

  // Send approval email only when transitioning from pending to active
  let notificationSent: boolean | null = null;

  if (
    target.status === "pending" &&
    nextStatus === "active"
  ) {
    try {
      const { data: emailResult, error: emailError } =
        await supabaseAdmin.functions.invoke(
          "send-approval-email",
          {
            body: {
              userId: id,
            },
          }
        );

      notificationSent =
        !emailError && emailResult?.success === true;

      if (!notificationSent) {
        console.error(
          "Approval email notification failed:",
          emailError?.message ||
            emailResult?.message ||
            "Unknown email notification error."
        );
      }
    } catch (error) {
      // Account activation remains successful even if email delivery fails
      notificationSent = false;

      console.error(
        "Approval email invocation error:",
        error instanceof Error
          ? error.message
          : "Unknown invocation error."
      );
    }
  }

  // Return final response
  return NextResponse.json({
    status: "success",
    message:
      nextStatus === "active"
        ? notificationSent === false
          ? "Akun berhasil diaktifkan, tetapi email pemberitahuan gagal dikirim."
          : "Akun berhasil diaktifkan."
        : "Akun berhasil ditangguhkan.",
    notificationSent,
    data: updated,
  });
}
