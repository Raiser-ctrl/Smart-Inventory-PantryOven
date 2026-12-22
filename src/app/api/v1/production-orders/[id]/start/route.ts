
import { NextResponse } from "next/server";
import { verifyApiStaff } from "@/lib/api-auth";
import {
  NO_STORE_HEADERS,
  isValidUuid,
  verifyRequestOrigin,
} from "@/lib/api-security";
import { CACHE_TAGS, invalidateTags } from "@/lib/cache-tags";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const productionOrderErrors: Record<
  string,
  { message: string; status: number }
> = {
  INVALID_INPUT: {
    message: "Invalid production order request.",
    status: 400,
  },
  PRODUCTION_ORDER_NOT_FOUND: {
    message: "Production order not found.",
    status: 404,
  },
  INVALID_PRODUCTION_ORDER_STATUS: {
    message: "This production order cannot be started.",
    status: 409,
  },
  PRODUCTION_ORDER_HAS_NO_ITEMS: {
    message: "This production order has no products.",
    status: 400,
  },
  INVALID_PRODUCT_OR_RECIPE: {
    message: "One or more products or recipes are invalid.",
    status: 400,
  },
};

const stockTransactionErrors: Record<
  string,
  { message: string; status: number }
> = {
  INSUFFICIENT_STOCK: {
    message: "Insufficient raw material stock to start production.",
    status: 409,
  },
  ITEM_NOT_FOUND: {
    message: "A required raw material item could not be found.",
    status: 404,
  },
  ITEM_ARCHIVED: {
    message: "A required raw material item has been archived.",
    status: 409,
  },
  INVALID_QUANTITY: {
    message: "Invalid raw material consumption quantity.",
    status: 400,
  },
  INVALID_QUANTITY_PRECISION: {
    message: "Raw material quantity supports up to four decimal places.",
    status: 400,
  },
  INVALID_TRANSACTION_TYPE: {
    message: "Invalid stock transaction type.",
    status: 400,
  },
  IDEMPOTENCY_KEY_CONFLICT: {
    message: "A stock transaction conflict occurred. Please retry.",
    status: 409,
  },
  INVALID_NOTES: {
    message: "Stock transaction notes are invalid.",
    status: 400,
  },
};

function resolveDatabaseError(message: string) {
  const normalizedMessage = message.toUpperCase();

  for (const [code, result] of Object.entries(productionOrderErrors)) {
    if (normalizedMessage.includes(code)) {
      return result;
    }
  }

  for (const [code, result] of Object.entries(stockTransactionErrors)) {
    if (normalizedMessage.includes(code)) {
      return result;
    }
  }

  if (normalizedMessage.includes("MATERIAL_ARCHIVED:")) {
    return {
      message: "A required raw material has been archived.",
      status: 409,
    };
  }

  if (normalizedMessage.includes("UNSUPPORTED_UNIT_CONVERSION:")) {
    return {
      message: "A raw material uses an unsupported unit conversion.",
      status: 400,
    };
  }

  if (normalizedMessage.includes("INVALID_CONSUMPTION_PRECISION:")) {
    return {
      message: "A calculated raw material quantity exceeds four decimal places.",
      status: 400,
    };
  }

  if (normalizedMessage.includes("INVALID_CONSUMPTION_QUANTITY:")) {
    return {
      message: "A calculated raw material consumption quantity is invalid.",
      status: 400,
    };
  }

  return null;
}

// POST /api/v1/production-orders/[id]/start
export async function POST(
  request: Request,
  { params }: RouteContext
) {
  const auth = await verifyApiStaff();

  if (!auth.authorized) {
    return NextResponse.json(
      {
        success: false,
        message: auth.message,
      },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  const originError = verifyRequestOrigin(request);
  if (originError) {
    return originError;
  }

  try {
    const { id } = await params;

    if (!isValidUuid(id)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid production order ID.",
        },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin.rpc(
      "start_production_order",
      {
        p_order_id: id,
        p_started_by: auth.profile.id,
      }
    );

    if (error) {
      console.error("[POST start-production-order RPC]", error);

      const mappedError = resolveDatabaseError(error.message);

      if (mappedError) {
        return NextResponse.json(
          {
            success: false,
            message: mappedError.message,
          },
          { status: mappedError.status }
        );
      }

      return NextResponse.json(
        {
          success: false,
          message: "Unable to start production order.",
        },
        { status: 500 }
      );
    }

    if (!data?.already_started) {
      invalidateTags(
        CACHE_TAGS.productionOrders,
        CACHE_TAGS.inventoryItems,
        CACHE_TAGS.inventoryAnalytics,
        CACHE_TAGS.inventoryTransactions
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: data?.already_started
          ? "Production order has already been started."
          : "Production started successfully.",
        data,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error(
      "[POST start-production-order] Unexpected error:",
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
