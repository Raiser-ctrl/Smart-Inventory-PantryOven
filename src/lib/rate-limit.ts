import "server-only";

import { NextResponse } from "next/server";
import { NO_STORE_HEADERS } from "@/lib/api-security";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

const MAX_BUCKET_ENTRIES = 2000;
const buckets = new Map<string, BucketEntry>();

function pruneExpiredBuckets(now: number, maxWindowMs: number): void {
  if (buckets.size <= MAX_BUCKET_ENTRIES) {
    return;
  }

  const cutoff = now - maxWindowMs;
  for (const [key, entry] of buckets.entries()) {
    const latest = entry.timestamps[entry.timestamps.length - 1] ?? 0;
    if (latest <= cutoff) {
      buckets.delete(key);
    }
  }
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;

  pruneExpiredBuckets(now, windowMs);

  const existing = buckets.get(key);
  const activeTimestamps = existing
    ? existing.timestamps.filter((ts) => ts > windowStart)
    : [];

  if (activeTimestamps.length >= limit) {
    const oldest = activeTimestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    buckets.set(key, { timestamps: activeTimestamps });

    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  activeTimestamps.push(now);
  buckets.set(key, { timestamps: activeTimestamps });

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - activeTimestamps.length),
    retryAfterSeconds: 0,
  };
}

export function rateLimitExceededResponse(
  result: RateLimitResult,
  message = "Terlalu banyak permintaan. Coba lagi sebentar."
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      message,
      retry_after_seconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
      },
    }
  );
}
