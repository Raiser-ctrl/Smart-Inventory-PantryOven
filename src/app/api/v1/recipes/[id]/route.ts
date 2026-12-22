
import { NextRequest, NextResponse } from "next/server";

import {
  verifyApiAdmin,
  verifyApiStaff,
} from "@/lib/api-auth";
import { CACHE_TAGS, invalidateTags } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MAX_INTEGER = 2147483647;
const MAX_NAME_LENGTH = 150;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_INGREDIENTS = 100;

const VALID_INGREDIENT_UNITS = [
  "gram",
  "ml",
  "pcs",
] as const;

type IngredientUnit =
  (typeof VALID_INGREDIENT_UNITS)[number];

type RecipeIngredientInput = {
  raw_material_item_id: string;
  quantity: number;
  unit: IngredientUnit;
  notes?: string;
};

type RecipeUpdateInput = {
  name: string;
  description?: string;
  yield_quantity: number;
  ingredients: RecipeIngredientInput[];
};

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function jsonError(message: string, status: number) {
  return NextResponse.json(
    {
      success: false,
      message,
    },
    {
      status,
      headers: noStoreHeaders,
    }
  );
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    UUID_REGEX.test(value)
  );
}

function verifyRequestOrigin(request: NextRequest) {
  const requestOrigin = request.headers.get("origin");

  const configuredOrigin =
    process.env.APP_ORIGIN ??
    (process.env.NODE_ENV === "development"
      ? "http://localhost:3000"
      : "");

  if (!configuredOrigin) {
    console.error("APP_ORIGIN belum dikonfigurasi.");

    return jsonError(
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

    return jsonError(
      "Konfigurasi origin server tidak valid.",
      500
    );
  }

  if (requestOrigin !== allowedOrigin) {
    return jsonError(
      "Origin request tidak diizinkan.",
      403
    );
  }

  return null;
}

function verifyJsonContentType(request: NextRequest) {
  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^application\/json(?:\s*;\s*charset\s*=\s*[\w-]+)?\s*$/i.test(
      contentType
    )
  ) {
    return jsonError(
      "Content-Type harus application/json.",
      415
    );
  }

  return null;
}

function validateRecipeUpdate(
  body: unknown
):
  | { valid: true; data: RecipeUpdateInput }
  | { valid: false; message: string } {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return {
      valid: false,
      message: "Data resep tidak valid.",
    };
  }

  const input = body as Record<string, unknown>;

  const allowedFields = [
    "name",
    "description",
    "yield_quantity",
    "ingredients",
  ];

  if (
    Object.keys(input).some(
      (key) => !allowedFields.includes(key)
    )
  ) {
    return {
      valid: false,
      message: "Terdapat field yang tidak diizinkan.",
    };
  }

  const name =
    typeof input.name === "string"
      ? input.name.trim()
      : "";

  if (
    name.length === 0 ||
    name.length > MAX_NAME_LENGTH
  ) {
    return {
      valid: false,
      message:
        "Nama resep wajib diisi dan maksimal 150 karakter.",
    };
  }

  let description: string | undefined;

  if (input.description !== undefined) {
    if (typeof input.description !== "string") {
      return {
        valid: false,
        message: "Deskripsi resep tidak valid.",
      };
    }

    description = input.description.trim();

    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return {
        valid: false,
        message:
          "Deskripsi resep maksimal 1000 karakter.",
      };
    }
  }

  if (
    !Number.isSafeInteger(input.yield_quantity) ||
    (input.yield_quantity as number) <= 0 ||
    (input.yield_quantity as number) > MAX_INTEGER
  ) {
    return {
      valid: false,
      message:
        "Jumlah hasil resep harus berupa bilangan bulat positif.",
    };
  }

  if (
    !Array.isArray(input.ingredients) ||
    input.ingredients.length === 0 ||
    input.ingredients.length > MAX_INGREDIENTS
  ) {
    return {
      valid: false,
      message:
        "Resep harus memiliki 1 sampai 100 bahan.",
    };
  }

  const ingredients: RecipeIngredientInput[] = [];
  const ingredientIds = new Set<string>();

  for (const ingredient of input.ingredients) {
    if (
      !ingredient ||
      typeof ingredient !== "object" ||
      Array.isArray(ingredient)
    ) {
      return {
        valid: false,
        message: "Data bahan tidak valid.",
      };
    }

    const value = ingredient as Record<string, unknown>;

    const allowedIngredientFields = [
      "raw_material_item_id",
      "quantity",
      "unit",
      "notes",
    ];

    if (
      Object.keys(value).some(
        (key) => !allowedIngredientFields.includes(key)
      )
    ) {
      return {
        valid: false,
        message:
          "Terdapat field bahan yang tidak diizinkan.",
      };
    }

    if (!isValidUuid(value.raw_material_item_id)) {
      return {
        valid: false,
        message: "ID bahan tidak valid.",
      };
    }

    if (ingredientIds.has(value.raw_material_item_id)) {
      return {
        valid: false,
        message:
          "Bahan yang sama tidak boleh dimasukkan dua kali.",
      };
    }

    ingredientIds.add(value.raw_material_item_id);

    if (
      !Number.isSafeInteger(value.quantity) ||
      (value.quantity as number) <= 0 ||
      (value.quantity as number) > MAX_INTEGER
    ) {
      return {
        valid: false,
        message:
          "Jumlah bahan harus berupa bilangan bulat positif.",
      };
    }

    if (
      typeof value.unit !== "string" ||
      !VALID_INGREDIENT_UNITS.some(
        (unit) => unit === value.unit
      )
    ) {
      return {
        valid: false,
        message: "Satuan bahan tidak valid.",
      };
    }

    let notes: string | undefined;

    if (value.notes !== undefined) {
      if (typeof value.notes !== "string") {
        return {
          valid: false,
          message: "Catatan bahan tidak valid.",
        };
      }

      notes = value.notes.trim();

      if (notes.length > 500) {
        return {
          valid: false,
          message:
            "Catatan bahan maksimal 500 karakter.",
        };
      }
    }

    ingredients.push({
      raw_material_item_id: value.raw_material_item_id,
      quantity: value.quantity as number,
      unit: value.unit as IngredientUnit,
      ...(notes ? { notes } : {}),
    });
  }

  return {
    valid: true,
    data: {
      name,
      ...(description !== undefined
        ? { description }
        : {}),
      yield_quantity: input.yield_quantity as number,
      ingredients,
    },
  };
}

// GET recipe detail for Admin and Staff
export async function GET(
  _request: NextRequest,
  context: RouteContext
) {
  try {
    const auth = await verifyApiStaff();

    if (!auth.authorized) {
      return jsonError(auth.message, auth.status);
    }

    const { id } = await context.params;

    if (!isValidUuid(id)) {
      return jsonError("ID resep tidak valid.", 400);
    }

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
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle();

    if (error) {
      console.error("GET recipe detail error:", {
        code: error.code,
        message: error.message,
      });

      return jsonError(
        "Gagal mengambil detail resep.",
        500
      );
    }

    if (!data) {
      return jsonError(
        "Resep tidak ditemukan.",
        404
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Detail resep berhasil diambil.",
        data,
      },
      {
        status: 200,
        headers: noStoreHeaders,
      }
    );
  } catch (error) {
    console.error(
      "GET recipe detail unexpected error:",
      error
    );

    return jsonError("Internal Server Error", 500);
  }
}

// PATCH update custom recipe for Admin only
export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const auth = await verifyApiAdmin();

    if (!auth.authorized) {
      return jsonError(auth.message, auth.status);
    }

    const { id } = await context.params;

    if (!isValidUuid(id)) {
      return jsonError("ID resep tidak valid.", 400);
    }

    const originError = verifyRequestOrigin(request);

    if (originError) {
      return originError;
    }

    const contentTypeError =
      verifyJsonContentType(request);

    if (contentTypeError) {
      return contentTypeError;
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonError(
        "Format JSON tidak valid.",
        400
      );
    }

    const validation = validateRecipeUpdate(body);

    if (!validation.valid) {
      return jsonError(
        validation.message,
        400
      );
    }

    const recipe = validation.data;

    const { data, error } = await supabaseAdmin.rpc(
      "update_recipe_with_ingredients",
      {
        p_recipe_id: id,
        p_name: recipe.name,
        p_description: recipe.description ?? null,
        p_yield_quantity: recipe.yield_quantity,
        p_ingredients: recipe.ingredients,
      }
    );

    if (error) {
      const message = error.message;

      if (
        message.includes("INVALID_RECIPE_INPUT") ||
        message.includes("INVALID_RECIPE_DESCRIPTION") ||
        message.includes("INVALID_RECIPE_INGREDIENT_COUNT") ||
        message.includes("INVALID_RECIPE_INGREDIENT")
      ) {
        return jsonError(
          "Data resep tidak valid.",
          400
        );
      }

      if (
        message.includes("INVALID_RECIPE_RAW_MATERIAL")
      ) {
        return jsonError(
          "Bahan tidak sesuai dengan kategori dan satuannya.",
          400
        );
      }

      if (
        message.includes("DUPLICATE_RECIPE_INGREDIENT")
      ) {
        return jsonError(
          "Bahan yang sama tidak boleh dimasukkan dua kali.",
          400
        );
      }

      if (message.includes("RECIPE_NOT_FOUND")) {
        return jsonError(
          "Resep tidak ditemukan.",
          404
        );
      }

      if (message.includes("RECIPE_NOT_EDITABLE")) {
        return jsonError(
          "Resep template tidak dapat diubah.",
          403
        );
      }

      console.error("PATCH recipe RPC error:", {
        code: error.code,
        message: error.message,
        details: error.details,
      });

      return jsonError(
        "Gagal memperbarui resep.",
        500
      );
    }

    if (
      !data ||
      typeof data !== "object" ||
      typeof data.recipe_id !== "string" ||
      !isValidUuid(data.recipe_id) ||
      data.recipe_id !== id
    ) {
      console.error(
        "PATCH recipe RPC returned invalid data."
      );

      return jsonError(
        "Respons database tidak valid.",
        500
      );
    }

    invalidateTags(
      CACHE_TAGS.recipes,
      CACHE_TAGS.productionOrders
    );

    return NextResponse.json(
      {
        success: true,
        message: "Resep berhasil diperbarui.",
        data: {
          id: data.recipe_id,
          ingredient_count: data.ingredient_count,
        },
      },
      {
        status: 200,
        headers: noStoreHeaders,
      }
    );
  } catch (error) {
    console.error(
      "PATCH recipe unexpected error:",
      error
    );

    return jsonError(
      "Internal Server Error",
      500
    );
  }
}
