import "server-only";

import { unstable_cache } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

async function fetchRecipesFromDb() {
  const { data, error } = await supabaseAdmin
    .from("recipes")
    .select(`
      id,
      product_item_id,
      name,
      description,
      source_type,
      yield_quantity,
      yield_unit,
      is_active,
      created_at,
      updated_at,
      product:items!recipes_product_item_id_fkey (
        id,
        name,
        unit,
        category
      ),
      recipe_ingredients (
        id,
        raw_material_item_id,
        quantity,
        unit,
        notes,
        raw_material:items!recipe_ingredients_raw_material_item_id_fkey (
          id,
          name,
          unit,
          category
        )
      )
    `)
    .order("name", { ascending: true });

  if (error) {
    console.error("GET recipes error:", {
      code: error.code,
      message: error.message,
    });
    throw new Error("Gagal mengambil data resep.");
  }

  return data ?? [];
}

const getCachedRecipesQuery = unstable_cache(
  fetchRecipesFromDb,
  ["recipes-list"],
  {
    tags: [CACHE_TAGS.recipes, CACHE_TAGS.inventoryItems],
    revalidate: 60,
  }
);

export async function getCachedRecipes() {
  return getCachedRecipesQuery();
}
