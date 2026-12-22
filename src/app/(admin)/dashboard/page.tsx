
import { cookies } from "next/headers";
import Link from "next/link";
import { performance } from "node:perf_hooks";

import {
  AlertTriangle,
  ArrowUpRight,
  ChartNoAxesCombined,
  Package,
  Repeat2,
  Trash2,
} from "lucide-react";

import { requireApprovedUser } from "@/lib/auth";
import { getInventoryItems } from "@/lib/inventory";
import { formatInteger } from "@/lib/format";
import {
  PO_ANALYTICS_PERIOD_COOKIE,
  parseAnalyticsPeriodCookie,
} from "@/lib/preference-cookies";

import {
  getInventoryAnalytics,
  type AnalyticsPeriod,
} from "@/lib/inventory-analytics";

import InventoryAnalytics from "@/components/dashboard/InventoryAnalytics";
import DashboardInventoryOverview from "@/components/dashboard/InventoryOverview";
import DashboardPeriodNav from "@/components/dashboard/DashboardPeriodNav";
import RecipeCollection from "@/components/dashboard/RecipeCollection";
import UpcomingProductionOrders from "@/components/dashboard/UpcomingProductionOrders";

export const dynamic = "force-dynamic";

type DashboardProps = {
  searchParams: Promise<{
    period?: string | string[];
  }>;
};

const measure =
  process.env.NODE_ENV === "development" ||
  process.env.PERF_DEBUG === "true";

async function measured<T>(
  label: string,
  fn: () => Promise<T>
): Promise<T> {
  if (!measure) return fn();

  const start = performance.now();

  try {
    return await fn();
  } finally {
    console.info(
      `[Dashboard] ${label}: ${Math.round(
        performance.now() - start
      )}ms`
    );
  }
}

export default async function DashboardPage({
  searchParams,
}: DashboardProps) {
  await measured("Auth", () => requireApprovedUser());

  const [params, cookieStore] = await Promise.all([
    searchParams,
    cookies(),
  ]);

  const requestedPeriod = Array.isArray(params.period)
    ? params.period[0]
    : params.period;

  const cookiePeriod = parseAnalyticsPeriodCookie(
    cookieStore.get(PO_ANALYTICS_PERIOD_COOKIE)?.value
  );

  const period: AnalyticsPeriod =
    requestedPeriod === "30"
      ? 30
      : requestedPeriod === "7"
        ? 7
        : (cookiePeriod ?? 7);

  // Inventory and analytics queries
  const inventoryPromise = measured(
    "Inventory Query",
    () => getInventoryItems()
  );

  const analyticsPromise = measured(
    "Analytics Query",
    () =>
      getInventoryAnalytics(period, {
        inventoryPromise,
      })
  );

  const [inventoryResult, analyticsResult] =
    await Promise.allSettled([
      inventoryPromise,
      analyticsPromise,
    ]);

  if (inventoryResult.status === "rejected") {
    console.error(
      "Dashboard inventory error:",
      inventoryResult.reason
    );
  }

  if (analyticsResult.status === "rejected") {
    console.error(
      "Dashboard analytics error:",
      analyticsResult.reason
    );
  }

  const inventoryError =
    inventoryResult.status === "rejected";

  const analyticsError =
    analyticsResult.status === "rejected";

  const items =
    inventoryResult.status === "fulfilled"
      ? inventoryResult.value
      : [];

  const analytics =
    analyticsResult.status === "fulfilled"
      ? analyticsResult.value
      : null;

  const activeItems = items.filter(
    (item) => !item.archived_at
  );

  const lowStockCount = activeItems.filter(
    (item) =>
      Number(item.current_stock) <=
      Number(item.minimum_stock)
  ).length;

  const rawMaterials = activeItems.filter(
    (item) => item.category === "raw_material"
  ).length;

  const finishedProducts = activeItems.filter(
    (item) => item.category === "finished_product"
  ).length;

  const overviewItems = activeItems.map((item) => ({
    ...item,
    current_stock: Number(item.current_stock),
    minimum_stock: Number(item.minimum_stock),
  }));

  const stockInCount = analytics?.totals.stock_in ?? 0;
  const stockOutCount = analytics?.totals.stock_out ?? 0;
  const usageCount = analytics?.totals.usage ?? 0;
  const wasteCount = analytics?.totals.waste ?? 0;
  const totalTransactions =
    stockInCount + stockOutCount + usageCount + wasteCount;

  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-5 lg:space-y-6">
      {/* Dashboard heading */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#343B32] sm:text-3xl">
          Dashboard
        </h1>

        <DashboardPeriodNav period={period} />
      </header>

      {/* Summary metrics (no duplicated item lists; details live in Inventory Overview) */}
      <section
        aria-label="Ringkasan operasional"
        className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {inventoryError ? (
          <div
            role="alert"
            className="po-panel rounded-[22px] border border-destructive/30 p-4 text-sm text-destructive sm:col-span-2"
          >
            Data inventory belum dapat dimuat.
          </div>
        ) : (
          <>
            {/* Low Stock */}
            <Link
              href={
                lowStockCount > 0
                  ? "/inventory?stock=low"
                  : "/inventory?status=active"
              }
              className={`flex min-w-0 flex-col gap-1.5 rounded-[22px] border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5 ${
                lowStockCount > 0
                  ? "border-amber-200 bg-amber-50/80 hover:bg-amber-50"
                  : "border-white/60 bg-white/55 hover:bg-white/85"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#343B32]">
                <AlertTriangle
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${
                    lowStockCount > 0
                      ? "text-amber-800"
                      : "text-[#536D50]"
                  }`}
                />

                <h2>Stok Rendah</h2>

                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 text-[#536D50]"
                />
              </div>

              <p className="text-2xl font-bold tabular-nums text-[#343B32]">
                {formatInteger(lowStockCount)}{" "}
                <span className="text-sm font-medium">item</span>
              </p>

              <p className="text-xs text-[#5F705B]">
                {lowStockCount > 0
                  ? "Perlu restock segera"
                  : activeItems.length > 0
                    ? "Semua di atas minimum"
                    : "Belum ada item aktif"}
              </p>
            </Link>

            {/* Active Items */}
            <Link
              href="/inventory?status=active"
              className="flex min-w-0 flex-col gap-1.5 rounded-[22px] border border-white/60 bg-white/55 p-4 transition-colors hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#343B32]">
                <Package
                  aria-hidden="true"
                  className="size-4 shrink-0 text-[#536D50]"
                />

                <h2>Item Aktif</h2>

                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 text-[#536D50]"
                />
              </div>

              <p className="text-2xl font-bold tabular-nums text-[#343B32]">
                {formatInteger(activeItems.length)}{" "}
                <span className="text-sm font-medium">item</span>
              </p>

              <p className="text-xs text-[#5F705B]">
                {formatInteger(rawMaterials)} bahan baku
                {" · "}
                {formatInteger(finishedProducts)} produk jadi
              </p>
            </Link>
          </>
        )}

        {analyticsError ? (
          <div
            role="alert"
            className="po-panel rounded-[22px] border border-destructive/30 p-4 text-sm text-destructive sm:col-span-2"
          >
            Ringkasan transaksi belum dapat dimuat.
          </div>
        ) : (
          <>
            {/* Transactions */}
            <Link
              href="/transactions"
              className="flex min-w-0 flex-col gap-1.5 rounded-[22px] border border-white/60 bg-white/55 p-4 transition-colors hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#343B32]">
                <Repeat2
                  aria-hidden="true"
                  className="size-4 shrink-0 text-[#536D50]"
                />

                <h2>Transaksi ({period}h)</h2>

                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 text-[#536D50]"
                />
              </div>

              <p className="text-2xl font-bold tabular-nums text-[#343B32]">
                {formatInteger(totalTransactions)}
              </p>

              <p className="text-xs text-[#5F705B]">
                {formatInteger(stockInCount)} masuk
                {" · "}
                {formatInteger(usageCount)} pakai
              </p>
            </Link>

            {/* Waste */}
            <Link
              href="/transactions?type=waste"
              className={`flex min-w-0 flex-col gap-1.5 rounded-[22px] border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5 ${
                wasteCount > 0
                  ? "border-amber-200 bg-amber-50/60 hover:bg-amber-50"
                  : "border-white/60 bg-white/55 hover:bg-white/85"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#343B32]">
                <Trash2
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${
                    wasteCount > 0
                      ? "text-amber-800"
                      : "text-[#536D50]"
                  }`}
                />

                <h2>Waste ({period}h)</h2>

                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 text-[#536D50]"
                />
              </div>

              <p className="text-2xl font-bold tabular-nums text-[#343B32]">
                {formatInteger(wasteCount)}{" "}
                <span className="text-sm font-medium">catatan</span>
              </p>

              <p className="text-xs text-[#5F705B]">
                {wasteCount > 0
                  ? "Periksa riwayat waste"
                  : "Tidak ada waste tercatat"}
              </p>
            </Link>
          </>
        )}
      </section>

      {/* Recipe Collection & Production Orders */}
      <section
        aria-label="Recipe collection and upcoming production orders"
        className={[
          "grid min-w-0 items-start gap-4",
          "xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]",
          "2xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]",
        ].join(" ")}
      >
        {/* Slim Recipe Collection */}
        <div className="min-w-0">
          <RecipeCollection />
        </div>

        {/* Wider Production Orders */}
        <div className="min-w-0">
          <UpcomingProductionOrders />
        </div>
      </section>

      {/* Operations overview */}
      <section
        aria-labelledby="operations-heading"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ChartNoAxesCombined
              aria-hidden="true"
              className="size-5 text-[#536d50]"
            />

            <h2
              id="operations-heading"
              className="text-lg font-semibold tracking-tight text-[#343B32]"
            >
              Ringkasan Operasional
            </h2>
          </div>

          <Link
            href="/transactions"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-[#536d50] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Lihat Riwayat

            <ArrowUpRight
              aria-hidden="true"
              className="size-4"
            />
          </Link>
        </div>

        {analyticsError && (
          <div
            role="alert"
            className="po-panel rounded-[22px] border border-destructive/30 p-4 text-sm text-destructive"
          >
            Data analytics belum dapat dimuat.
          </div>
        )}

        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
          {analytics && (
            <div className="min-w-0">
              <InventoryAnalytics
                period={period}
                data={{
                  daily: analytics.daily,
                  itemSeries: analytics.itemSeries,
                }}
              />
            </div>
          )}

          {!inventoryError && (
            <div className="min-w-0">
              <DashboardInventoryOverview
                items={overviewItems}
              />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
