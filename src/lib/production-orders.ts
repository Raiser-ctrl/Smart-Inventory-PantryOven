import "server-only";

import { unstable_cache } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

async function fetchProductionOrdersFromDb() {
  const { data: orders, error } = await supabaseAdmin
    .from("production_orders")
    .select(
      `
        id,
        order_type,
        status,
        production_start_at,
        due_at,
        notes,
        created_by,
        started_by,
        completed_by,
        cancelled_by,
        started_at,
        completed_at,
        cancelled_at,
        created_at,
        updated_at
      `
    )
    .order("production_start_at", { ascending: true });

  if (error) {
    console.error("[GET production-orders]", error);
    throw new Error("Unable to fetch production orders.");
  }

  const orderIds = (orders ?? []).map((order) => order.id);

  if (orderIds.length === 0) {
    return [];
  }

  const { data: orderItems, error: itemsError } = await supabaseAdmin
    .from("production_order_items")
    .select("id, production_order_id, product_item_id, recipe_id, quantity")
    .in("production_order_id", orderIds);

  if (itemsError) {
    console.error("[GET production-order-items]", itemsError);
    throw new Error("Unable to fetch production order items.");
  }

  const productIds = [
    ...new Set((orderItems ?? []).map((item) => item.product_item_id)),
  ];
  const recipeIds = [
    ...new Set((orderItems ?? []).map((item) => item.recipe_id)),
  ];

  const [productsResult, recipesResult] = await Promise.all([
    productIds.length > 0
      ? supabaseAdmin
          .from("items")
          .select("id, name, unit, category")
          .in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
    recipeIds.length > 0
      ? supabaseAdmin
          .from("recipes")
          .select("id, name, yield_quantity, yield_unit, is_active")
          .in("id", recipeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (productsResult.error || recipesResult.error) {
    console.error("[GET production-order relations]", {
      productsError: productsResult.error,
      recipesError: recipesResult.error,
    });
    throw new Error("Unable to fetch order details.");
  }

  const productMap = new Map(
    (productsResult.data ?? []).map((product) => [product.id, product])
  );
  const recipeMap = new Map(
    (recipesResult.data ?? []).map((recipe) => [recipe.id, recipe])
  );

  const itemsByOrder = new Map<string, unknown[]>();
  for (const item of orderItems ?? []) {
    const current = itemsByOrder.get(item.production_order_id) ?? [];
    current.push({
      id: item.id,
      quantity: item.quantity,
      product: productMap.get(item.product_item_id) ?? null,
      recipe: recipeMap.get(item.recipe_id) ?? null,
    });
    itemsByOrder.set(item.production_order_id, current);
  }

  return (orders ?? []).map((order) => ({
    ...order,
    items: itemsByOrder.get(order.id) ?? [],
  }));
}

const getCachedProductionOrdersQuery = unstable_cache(
  fetchProductionOrdersFromDb,
  ["production-orders-list"],
  {
    tags: [
      CACHE_TAGS.productionOrders,
      CACHE_TAGS.recipes,
      CACHE_TAGS.inventoryItems,
    ],
    revalidate: 30,
  }
);

export async function getCachedProductionOrders() {
  return getCachedProductionOrdersQuery();
}
