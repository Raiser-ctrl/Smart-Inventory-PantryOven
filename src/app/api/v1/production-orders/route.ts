
import { NextResponse } from "next/server";
import { verifyApiStaff } from "@/lib/api-auth";
import {
  NO_STORE_HEADERS,
  isValidUuid,
  verifyJsonContentType,
  verifyRequestOrigin,
} from "@/lib/api-security";
import {
  CACHE_TAGS,
  invalidateTags,
  jsonWithETag,
} from "@/lib/cache-tags";
import { getCachedProductionOrders } from "@/lib/production-orders";
import { supabaseAdmin } from "@/lib/supabase-admin";

type ProductionOrderInputItem = {
  product_item_id: string;
  recipe_id: string;
  quantity: number;
};

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

// GET /api/v1/production-orders
export async function GET(request: Request) {
  const auth = await verifyApiStaff();

  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, message: auth.message },
      { status: auth.status }
    );
  }

  try {
    const result = await getCachedProductionOrders();

    return jsonWithETag(
      request,
      {
        success: true,
        data: result,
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
      "[GET production-orders] Unexpected error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "An unexpected error occurred.",
      },
      { status: 500 }
    );
  }
}

// POST /api/v1/production-orders
export async function POST(request: Request) {
  const auth = await verifyApiStaff();

  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, message: auth.message },
      { status: auth.status }
    );
  }

  try {
    const originError = verifyRequestOrigin(request);
    if (originError) {
      return originError;
    }

    const contentTypeError = verifyJsonContentType(request);
    if (contentTypeError) {
      return contentTypeError;
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid JSON payload.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid production order payload.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const input = body as Record<string, unknown>;
    const allowedFields = ["production_start_at", "due_at", "notes", "items"];

    if (Object.keys(input).some((key) => !allowedFields.includes(key))) {
      return NextResponse.json(
        {
          success: false,
          message: "Unexpected fields in request payload.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const {
      production_start_at,
      due_at,
      notes,
      items,
    } = input;

    if (
      !isValidDate(production_start_at) ||
      !isValidDate(due_at)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid production schedule.",
        },
        { status: 400 }
      );
    }

    if (
      new Date(due_at).getTime() <
      new Date(production_start_at).getTime()
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Due date cannot be earlier than production start.",
        },
        { status: 400 }
      );
    }

    if (
      notes !== undefined &&
      notes !== null &&
      (typeof notes !== "string" || notes.length > 1000)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Notes must not exceed 1000 characters.",
        },
        { status: 400 }
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "At least one product is required.",
        },
        { status: 400 }
      );
    }

    const normalizedItems: ProductionOrderInputItem[] = [];

    for (const item of items) {
      if (
        !isValidUuid(item?.product_item_id) ||
        !isValidUuid(item?.recipe_id) ||
        !Number.isSafeInteger(item?.quantity) ||
        item.quantity <= 0 ||
        item.quantity > 2147483647
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "Invalid product or quantity.",
          },
          { status: 400 }
        );
      }

      normalizedItems.push({
        product_item_id: item.product_item_id,
        recipe_id: item.recipe_id,
        quantity: item.quantity,
      });
    }

    const productIds = normalizedItems.map(
      (item) => item.product_item_id
    );

    if (new Set(productIds).size !== productIds.length) {
      return NextResponse.json(
        {
          success: false,
          message: "A product can only appear once in an order.",
        },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin.rpc(
      "create_production_order",
      {
        p_created_by: auth.profile.id,
        p_production_start_at: production_start_at,
        p_due_at: due_at,
        p_notes: notes?.trim() || null,
        p_items: normalizedItems,
      }
    );

    if (error) {
      console.error("[POST production-orders RPC]", error);

      const validationErrors: Record<string, string> = {
        INVALID_SCHEDULE: "Invalid production schedule.",
        NOTES_TOO_LONG:
          "Notes must not exceed 1000 characters.",
        INVALID_ORDER_ITEMS: "Invalid order items.",
        ORDER_ITEMS_REQUIRED:
          "At least one product is required.",
        DUPLICATE_PRODUCT:
          "A product can only appear once in an order.",
        INVALID_PRODUCT_OR_RECIPE:
          "One or more products or recipes are invalid.",
      };

      const matchedError = Object.entries(
        validationErrors
      ).find(([key]) => error.message.includes(key));

      if (matchedError) {
        return NextResponse.json(
          {
            success: false,
            message: matchedError[1],
          },
          { status: 400 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          message: "Unable to create production order.",
        },
        { status: 500 }
      );
    }

    invalidateTags(CACHE_TAGS.productionOrders);

    return NextResponse.json(
      {
        success: true,
        message: "Production order created successfully.",
        data,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error(
      "[POST production-orders] Unexpected error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "An unexpected error occurred.",
      },
      { status: 500 }
    );
  }
}
