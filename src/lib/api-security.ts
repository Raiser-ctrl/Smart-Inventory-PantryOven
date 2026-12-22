import "server-only";

import { NextResponse } from "next/server";

export const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/**
 * Verify that mutating requests originate from the configured application origin.
 */
export function verifyRequestOrigin(
  request: Request,
  formatError: (message: string, status: number) => NextResponse = (
    message,
    status
  ) =>
    NextResponse.json(
      { success: false, message },
      { status, headers: NO_STORE_HEADERS }
    )
): NextResponse | null {
  const configuredOrigin =
    process.env.APP_ORIGIN ??
    (process.env.NODE_ENV === "development"
      ? "http://localhost:3000"
      : "");

  if (!configuredOrigin) {
    console.error("APP_ORIGIN belum dikonfigurasi.");

    return formatError(
      "Konfigurasi origin server belum lengkap.",
      500
    );
  }

  let allowedOrigin: string;

  try {
    const parsedOrigin = new URL(configuredOrigin);

    if (
      !["http:", "https:"].includes(parsedOrigin.protocol) ||
      parsedOrigin.origin === "null" ||
      parsedOrigin.username ||
      parsedOrigin.password ||
      parsedOrigin.pathname !== "/" ||
      parsedOrigin.search ||
      parsedOrigin.hash
    ) {
      throw new Error("Invalid APP_ORIGIN");
    }

    allowedOrigin = parsedOrigin.origin;
  } catch {
    console.error("APP_ORIGIN tidak valid.");

    return formatError(
      "Konfigurasi origin server tidak valid.",
      500
    );
  }

  if (request.headers.get("origin") !== allowedOrigin) {
    return formatError(
      "Origin request tidak diizinkan.",
      403
    );
  }

  return null;
}

/**
 * Enforce an application/json Content-Type header (with optional charset).
 */
export function verifyJsonContentType(
  request: Request,
  formatError: (message: string, status: number) => NextResponse = (
    message,
    status
  ) =>
    NextResponse.json(
      { success: false, message },
      { status, headers: NO_STORE_HEADERS }
    )
): NextResponse | null {
  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^application\/json(?:\s*;\s*charset\s*=\s*[\w-]+)?\s*$/i.test(
      contentType
    )
  ) {
    return formatError(
      "Content-Type harus application/json.",
      415
    );
  }

  return null;
}
