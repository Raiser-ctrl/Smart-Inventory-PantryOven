"use client";

import Link from "next/link";
import {
  PO_ANALYTICS_PERIOD_COOKIE,
  setClientCookie,
} from "@/lib/preference-cookies";

type Props = {
  period: 7 | 30;
};

export default function DashboardPeriodNav({ period }: Props) {
  return (
    <nav
      aria-label="Periode analitik"
      className="inline-flex shrink-0 gap-1 rounded-2xl border border-white/35 bg-white/35 p-1 backdrop-blur-xl"
    >
      {([7, 30] as const).map((days) => (
        <Link
          key={days}
          href={`/dashboard?period=${days}`}
          prefetch={false}
          onClick={() =>
            setClientCookie(PO_ANALYTICS_PERIOD_COOKIE, String(days))
          }
          aria-current={period === days ? "page" : undefined}
          className={[
            "inline-flex min-h-10 items-center",
            "rounded-xl px-4 text-xs font-semibold",
            "transition-colors",
            "focus-visible:outline-2",
            "focus-visible:outline-offset-2",
            period === days
              ? "bg-[#536d50] text-white"
              : "text-[#536D50] hover:bg-white/40 hover:text-[#343B32]",
          ].join(" ")}
        >
          {days} Hari
        </Link>
      ))}
    </nav>
  );
}
