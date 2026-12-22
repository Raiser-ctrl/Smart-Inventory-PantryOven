
import { NextResponse } from "next/server";

import { verifyApiStaff } from "@/lib/api-auth";
import {
  NO_STORE_HEADERS,
  verifyJsonContentType,
  verifyRequestOrigin,
} from "@/lib/api-security";
import { supabaseAdmin } from "@/lib/supabase-admin";

function failedResponse(message: string, status: number) {
  return NextResponse.json(
    { status: "failed", message },
    { status, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(request: Request) {
  const auth = await verifyApiStaff();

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

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !("full_name" in body) ||
    typeof body.full_name !== "string"
  ) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Nama lengkap wajib diisi.",
      },
      { status: 400 }
    );
  }

  const fullName = body.full_name.trim().replace(/\s+/g, " ");

  if (fullName.length < 2 || fullName.length > 80) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Nama lengkap harus terdiri dari 2–80 karakter.",
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .update({
      full_name: fullName,
      updated_at: new Date().toISOString(),
    })
    .eq("id", auth.profile.id)
    .select("id, full_name, avatar_path, role, status")
    .single();

  if (error || !data) {
    return NextResponse.json(
      {
        status: "failed",
        message: "Gagal memperbarui profil.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    status: "success",
    message: "Profil berhasil diperbarui.",
    data,
  });
}
