
import { NextRequest, NextResponse } from "next/server";

import {
  verifyApiAdmin,
  verifyApiStaff,
} from "@/lib/api-auth";
import {
  CACHE_TAGS,
  invalidateTags,
  jsonWithETag,
} from "@/lib/cache-tags";
import { getCachedRecipes } from "@/lib/recipes";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MAX_NAME_LENGTH = 150;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_INGREDIENTS = 100;
const MAX_INTEGER = 2147483647;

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

type RecipeInput = {
  product_item_id: string;
  name: string;
  description?: string;
  yield_quantity: number;
  ingredients: RecipeIngredientInput[];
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

// Verify same-origin write requests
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

// Validate JSON Content-Type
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

// Validate UUID
function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    UUID_REGEX.test(value)
  );
}

// Validate recipe input
function validateRecipeInput(
  body: unknown
):
  | { valid: true; data: RecipeInput }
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
    "product_item_id",
    "name",
    "description",
    "yield_quantity",
    "ingredients",
  ];

  const hasUnexpectedFields = Object.keys(input).some(
    (key) => !allowedFields.includes(key)
  );

  if (hasUnexpectedFields) {
    return {
      valid: false,
      message: "Terdapat field yang tidak diizinkan.",
    };
  }

  if (!isValidUuid(input.product_item_id)) {
    return {
      valid: false,
      message: "Produk tidak valid.",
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

    const hasUnexpectedIngredientFields =
      Object.keys(value).some(
        (key) => !allowedIngredientFields.includes(key)
      );

    if (hasUnexpectedIngredientFields) {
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
      product_item_id: input.product_item_id,
      name,
      ...(description ? { description } : {}),
      yield_quantity: input.yield_quantity as number,
      ingredients,
    },
  };
}

// GET recipes for Admin and Staff
export async function GET(request: NextRequest) {
  try {
    const auth = await verifyApiStaff();

    if (!auth.authorized) {
      return jsonError(auth.message, auth.status);
    }

    const recipes = await getCachedRecipes();

    return jsonWithETag(
      request,
      {
        success: true,
        message: "Data resep berhasil diambil.",
        data: recipes,
      },
      "private, no-cache",
      {
        headers: {
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (error) {
    console.error(
      "GET recipes unexpected error:",
      error
    );

    return jsonError("Internal Server Error", 500);
  }
}

// POST create recipe for Admin only
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyApiAdmin();

    if (!auth.authorized) {
      return jsonError(auth.message, auth.status);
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

    const validation = validateRecipeInput(body);

    if (!validation.valid) {
      return jsonError(
        validation.message,
        400
      );
    }

    const recipe = validation.data;

    const { data, error } = await supabaseAdmin.rpc(
      "create_recipe_with_ingredients",
      {
        p_product_item_id: recipe.product_item_id,
        p_name: recipe.name,
        p_description: recipe.description ?? null,
        p_yield_quantity: recipe.yield_quantity,
        p_created_by: auth.profile.id,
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
        message.includes("INVALID_RECIPE_PRODUCT") ||
        message.includes("INVALID_RECIPE_RAW_MATERIAL")
      ) {
        return jsonError(
          "Produk atau bahan tidak sesuai dengan kategori dan satuannya.",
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

      if (
        error.code === "23505" ||
        message.includes("recipes_product_item_id_key")
      ) {
        return jsonError(
          "Produk ini sudah memiliki resep.",
          409
        );
      }

      console.error("POST recipes RPC error:", {
        code: error.code,
        message: error.message,
        details: error.details,
      });

      return jsonError(
        "Gagal menyimpan resep.",
        500
      );
    }

    if (
      !data ||
      typeof data !== "object" ||
      typeof data.recipe_id !== "string" ||
      !isValidUuid(data.recipe_id)
    ) {
      console.error(
        "POST recipes RPC returned invalid data."
      );

      return jsonError(
        "Respons database tidak valid.",
        500
      );
    }

    invalidateTags(CACHE_TAGS.recipes);

    return NextResponse.json(
      {
        success: true,
        message: "Resep berhasil dibuat.",
        data: {
          id: data.recipe_id,
          ingredient_count: data.ingredient_count,
        },
      },
      {
        status: 201,
        headers: noStoreHeaders,
      }
    );
  } catch (error) {
    console.error(
      "POST recipes unexpected error:",
      error
    );

    return jsonError(
      "Internal Server Error",
      500
    );
  }
}
