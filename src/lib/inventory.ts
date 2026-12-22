import "server-only";

import { unstable_cache } from "next/cache";
import { performance } from "node:perf_hooks";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

export type InventoryItem = {
  id: string;
  name: string;
  category: "raw_material" | "finished_product";
  unit: string;
  initial_stock: number;
  minimum_stock: number;
  current_stock: number;
  archived_at: string | null;
};

const shouldMeasurePerformance =
  process.env.NODE_ENV === "development" ||
  process.env.PERF_DEBUG === "true";

async function fetchInventoryItemsFromDb(): Promise<InventoryItem[]> {
  const startedAt = performance.now();

  const { data, error } = await supabaseAdmin
    .from("inventory_current_stock")
    .select(
      "id, name, category, unit, initial_stock, minimum_stock, current_stock, archived_at"
    )
    .order("name", { ascending: true });

  if (shouldMeasurePerformance) {
    console.info(
      `[Inventory DB] Query: ${Math.round(
        performance.now() - startedAt
      )}ms`
    );
  }

  if (error) {
    console.error("Inventory database error:", {
      code: error.code,
      message: error.message,
      details: error.details,
    });

    throw new Error("Gagal mengambil data inventory.");
  }

  return (data ?? []) as InventoryItem[];
}

const getCachedInventoryItems = unstable_cache(
  fetchInventoryItemsFromDb,
  ["inventory-current-stock"],
  {
    tags: [CACHE_TAGS.inventoryItems],
    revalidate: 30,
  }
);

export async function getInventoryItems(): Promise<InventoryItem[]> {
  return getCachedInventoryItems();
}