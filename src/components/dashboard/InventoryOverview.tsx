"use client";

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from "react";
import Link from "next/link";

import {
  integerFormatter as formatter,
  getExactTooltip,
} from "@/lib/format";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Package,
} from "lucide-react";

type Tab = "attention" | "inventory";

type InventoryItem = {
  id: string;
  name: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
};

type Props = {
  items: InventoryItem[];
};

const tabs: { value: Tab; label: string }[] = [
  { value: "attention", label: "Perlu Perhatian" },
  { value: "inventory", label: "Inventaris" },
];

const SWIPE_THRESHOLD = 65;
const VERTICAL_RATIO = 1.4;

function isLowStock(item: InventoryItem) {
  return item.current_stock <= item.minimum_stock;
}

export default function DashboardInventoryOverview({
  items,
}: Props) {
  const [activeTab, setActiveTab] =
    useState<Tab>("attention");

  const panelId = useId();
  const headingId = useId();

  const tabRefs = useRef<
    Partial<Record<Tab, HTMLButtonElement | null>>
  >({});

  const touchStart = useRef<{
    x: number;
    y: number;
  } | null>(null);

  const safeItems = Array.isArray(items) ? items : [];

  const lowStockItems = safeItems
    .filter(isLowStock)
    .sort(
      (a, b) =>
        a.current_stock -
        a.minimum_stock -
        (b.current_stock - b.minimum_stock)
    );

  const visibleItems = activeTab === "attention"
    ? lowStockItems.slice(0, 5)
    : [...safeItems]
        .sort((a, b) => Number(isLowStock(b)) - Number(isLowStock(a)))
        .slice(0, 5);

  const changeTab = (nextTab: Tab, focus = false) => {
    setActiveTab(nextTab);

    const button = tabRefs.current[nextTab];

    button?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    });

    if (focus) {
      button?.focus({ preventScroll: true });
    }
  };

  const moveTab = (direction: -1 | 1) => {
    const currentIndex = tabs.findIndex(
      (tab) => tab.value === activeTab
    );

    const nextIndex = Math.max(
      0,
      Math.min(
        tabs.length - 1,
        currentIndex + direction
      )
    );

    if (nextIndex !== currentIndex) {
      changeTab(tabs[nextIndex].value);
    }
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    tab: Tab
  ) => {
    const currentIndex = tabs.findIndex(
      (entry) => entry.value === tab
    );

    let nextIndex: number;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % tabs.length;
        break;

      case "ArrowLeft":
        nextIndex =
          (currentIndex - 1 + tabs.length) %
          tabs.length;
        break;

      case "Home":
        nextIndex = 0;
        break;

      case "End":
        nextIndex = tabs.length - 1;
        break;

      default:
        return;
    }

    event.preventDefault();
    changeTab(tabs[nextIndex].value, true);
  };

  const handleTouchStart = (
    event: TouchEvent<HTMLDivElement>
  ) => {
    if (event.touches.length !== 1) {
      touchStart.current = null;
      return;
    }

    touchStart.current = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
    };
  };

  const handleTouchEnd = (
    event: TouchEvent<HTMLDivElement>
  ) => {
    const start = touchStart.current;
    touchStart.current = null;

    if (
      !start ||
      event.changedTouches.length !== 1
    ) {
      return;
    }

    const deltaX =
      event.changedTouches[0].clientX - start.x;

    const deltaY =
      event.changedTouches[0].clientY - start.y;

    if (
      Math.abs(deltaX) < SWIPE_THRESHOLD ||
      Math.abs(deltaX) <
        Math.abs(deltaY) * VERTICAL_RATIO
    ) {
      return;
    }

    moveTab(deltaX < 0 ? 1 : -1);
  };

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 overflow-hidden rounded-[26px] border border-white/55 bg-white/45 text-[#343B32] shadow-[0_10px_36px_rgba(52,59,50,0.045)] backdrop-blur-xl"
    >
      {/* Header */}
      <div className="flex items-center gap-2.5 px-3.5 pt-4 sm:px-5 sm:pt-5">
        <Package
          aria-hidden="true"
          className="size-4 shrink-0 text-[#5F705B]"
        />

        <h2
          id={headingId}
          className="text-sm font-semibold sm:text-base"
        >
          Ringkasan Inventaris
        </h2>
      </div>

      {/* Tabs */}
      <div className="mt-3 px-3.5 sm:px-5">
        <div
          role="tablist"
          aria-label="Bagian ringkasan inventaris"
          className="inline-flex max-w-full gap-1 rounded-2xl border border-[#8FA58A]/15 bg-[#F8F6EF]/75 p-1"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.value;

            return (
              <button
                key={tab.value}
                ref={(element) => {
                  tabRefs.current[tab.value] = element;
                }}
                type="button"
                role="tab"
                id={`${panelId}-${tab.value}`}
                aria-selected={active}
                aria-controls={panelId}
                tabIndex={active ? 0 : -1}
                onClick={() =>
                  changeTab(tab.value)
                }
                onKeyDown={(event) =>
                  handleTabKeyDown(event, tab.value)
                }
                className={`min-h-11 shrink-0 rounded-xl px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8FA58A]/55 sm:text-sm ${
                  active
                    ? "bg-white text-[#343B32] shadow-sm"
                    : "text-[#536D50] hover:bg-white/65 hover:text-[#343B32]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Swipeable tab content */}
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${panelId}-${activeTab}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchStart.current = null;
        }}
        className="min-h-[120px] px-3.5 py-3 outline-none [touch-action:pan-y] sm:px-5"
      >
        {(activeTab === "attention" ||
          activeTab === "inventory") && (
          <>
            {visibleItems.length === 0 ? (
              <div className="flex min-h-[110px] items-center gap-2.5">
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 shrink-0 text-emerald-600"
                />

                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {safeItems.length === 0
                      ? "Belum ada item inventaris"
                      : activeTab === "attention"
                        ? "Semua stok aman"
                        : "Belum ada item inventaris"}
                  </p>

                  <p className="mt-1 text-xs text-[#5F705B]">
                    {safeItems.length === 0
                      ? "Tambahkan item untuk mulai mencatat stok."
                      : activeTab === "attention"
                        ? "Tidak ada item yang perlu restock."
                        : "Belum ada item yang bisa ditampilkan."}
                  </p>
                </div>
              </div>
            ) : (
              <ul className="space-y-2">
                {visibleItems.map((item) => {
                  const low = isLowStock(item);

                  return (
                    <li
                      key={item.id}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-[#8FA58A]/15 bg-white/60 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {low ? (
                          <AlertTriangle
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-amber-600"
                          />
                        ) : (
                          <CheckCircle2
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-emerald-600"
                          />
                        )}

                        <div className="min-w-0">
                          <p
                            className="break-words text-sm font-medium [overflow-wrap:anywhere]"
                            title={item.name}
                          >
                            {item.name}
                          </p>

                          <p
                            title={getExactTooltip(
                              item.minimum_stock,
                              item.unit
                            )}
                            className="mt-0.5 text-xs text-[#5F705B]"
                          >
                            Min{" "}
                            {formatter.format(
                              item.minimum_stock
                            )}{" "}
                            {item.unit}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p
                          title={getExactTooltip(
                            item.current_stock,
                            item.unit
                          )}
                          className="text-sm font-semibold tabular-nums"
                        >
                          {formatter.format(
                            item.current_stock
                          )}{" "}
                          {item.unit}
                        </p>

                        {activeTab === "inventory" && (
                          <p
                            className={`mt-0.5 text-[11px] ${
                              low
                                ? "text-amber-600"
                                : "text-[#5F705B]"
                            }`}
                          >
                            {low ? "Stok rendah" : "Aman"}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

      </div>

      {/* Footer navigation */}
      <div className="border-t border-[#8FA58A]/15 px-3.5 py-2 sm:px-5">
        <Link
          href={activeTab === "attention" && lowStockItems.length > 0
            ? "/inventory?stock=low"
            : "/inventory?status=active"}
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-[#536D50] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8FA58A]/55"
        >
          Lihat inventaris

          <ArrowUpRight
            aria-hidden="true"
            className="size-3.5"
          />
        </Link>
      </div>
    </section>
  );
}
