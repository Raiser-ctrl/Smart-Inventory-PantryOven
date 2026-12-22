import "server-only";

import { createHash } from "crypto";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

export const CACHE_TAGS = {
  inventoryItems: "inventory-items",
  inventoryAnalytics: "inventory-analytics",
  inventoryTransactions: "inventory-transactions",
  recipes: "recipes",
  productionOrders: "production-orders",
} as const;

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS];

export function invalidateTags(...tags: CacheTag[]): void {
  const uniqueTags = new Set(tags);
  for (const tag of uniqueTags) {
    revalidateTag(tag, { expire: 0 });
  }
}

function normalizeETagValue(value: string): string {
  return value.trim().replace(/^W\//, "");
}

function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
  if (!headerValue) {
    return false;
  }

  const normalizedTarget = normalizeETagValue(etag);
  return headerValue
    .split(",")
    .map((part) => normalizeETagValue(part))
    .some((candidate) => candidate === "*" || candidate === normalizedTarget);
}

export function jsonWithETag(
  request: Request,
  body: unknown,
  cacheControl = "private, no-cache",
  init?: ResponseInit
): NextResponse {
  const serialized = JSON.stringify(body);
  const hash = createHash("sha256").update(serialized).digest("base64url");
  const etag = `"${hash}"`;

  const headers = new Headers(init?.headers);
  headers.set("ETag", etag);
  headers.set("Cache-Control", cacheControl);
  headers.set("Vary", "Cookie, Authorization");

  if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, {
      status: 304,
      headers,
    });
  }

  headers.set("Content-Type", "application/json; charset=utf-8");

  return new NextResponse(serialized, {
    status: init?.status ?? 200,
    statusText: init?.statusText,
    headers,
  });
}
