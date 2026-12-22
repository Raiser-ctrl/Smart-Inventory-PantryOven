
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatInteger as formatNumber } from "@/lib/format";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Recipe } from "@/components/dashboard/RecipeCollection";
import {
  fetchWithClientCache,
  invalidateClientCache,
} from "@/lib/client-cache";

type ProductionOrderStatus =
  | "upcoming"
  | "planned"
  | "in_progress"
  | "completed"
  | "cancelled"
  | string;

type ProductionOrderItem = {
  id: string;
  quantity: number;
  product: {
    id: string;
    name: string;
    unit: string;
    category: string;
  } | null;
  recipe: {
    id: string;
    name: string;
    yield_quantity: number;
    yield_unit: string;
    is_active: boolean;
  } | null;
};

type ProductionOrder = {
  id: string;
  order_type: string;
  status: ProductionOrderStatus;
  production_start_at: string;
  due_at: string | null;
  notes: string | null;
  created_at: string;
  items: ProductionOrderItem[];
};

type OrdersResponse = {
  success: boolean;
  message?: string;
  data?: ProductionOrder[];
};

type RecipesResponse = {
  success: boolean;
  message?: string;
  data?: Recipe[];
};

type CreateOrderResponse = {
  success: boolean;
  message?: string;
  data?: unknown;
};

type OrderFormItem = {
  id: string;
  recipeId: string;
  quantity: string;
};

function createLocalDateTimeValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;

  return new Date(date.getTime() - offset)
    .toISOString()
    .slice(0, 16);
}

function createDefaultStartDate() {
  const date = new Date();
  date.setMinutes(date.getMinutes() + 30);

  return createLocalDateTimeValue(date);
}

function createDefaultDueDate() {
  const date = new Date();
  date.setHours(date.getHours() + 4);

  return createLocalDateTimeValue(date);
}

function formatDateTime(value: string | null) {
  if (!value) return "Belum ditentukan";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Tanggal tidak valid";
  }

  const sameYear = date.getFullYear() === new Date().getFullYear();

  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getStatusLabel(status: ProductionOrderStatus) {
  switch (status) {
    case "upcoming":
    case "planned":
      return "Upcoming";
    case "in_progress":
      return "In Progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return status.replaceAll("_", " ");
  }
}

function getStatusClass(status: ProductionOrderStatus) {
  switch (status) {
    case "upcoming":
    case "planned":
      return "border-blue-200 bg-blue-50 text-blue-700";
    case "in_progress":
      return "border-amber-200 bg-amber-50 text-amber-700";
    case "completed":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "cancelled":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-[#8fa58a]/25 bg-[#8fa58a]/10 text-[#536d50]";
  }
}

function OrderSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[0, 1].map((item) => (
        <div
          key={item}
          className="animate-pulse rounded-[20px] border border-[#8fa58a]/15 bg-white/40 p-4"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="h-4 w-32 rounded bg-[#eedcc7]/70" />
            <div className="h-5 w-20 rounded-full bg-[#eedcc7]/70" />
          </div>
          <div className="mb-3 h-3 w-2/3 rounded bg-[#eedcc7]/50" />
          <div className="h-3 w-1/2 rounded bg-[#eedcc7]/50" />
        </div>
      ))}
    </div>
  );
}

type OrderActionType = "start" | "complete" | "cancel";

type PendingOrderAction = {
  order: ProductionOrder;
  type: OrderActionType;
};

type OrderActionResponse = {
  success?: boolean;
  message?: string;
  data?: {
    already_started?: boolean;
    already_completed?: boolean;
    already_cancelled?: boolean;
  };
};

function createEmptyFormItem(): OrderFormItem {
  const id =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  return {
    id,
    recipeId: "",
    quantity: "1",
  };
}

export default function UpcomingProductionOrders() {
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actingOrderId, setActingOrderId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] =
    useState<PendingOrderAction | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const [productionStartAt, setProductionStartAt] = useState(
    createDefaultStartDate
  );

  const [dueAt, setDueAt] = useState(createDefaultDueDate);
  const [notes, setNotes] = useState("");

  const [formItems, setFormItems] = useState<OrderFormItem[]>([
    createEmptyFormItem(),
  ]);

  const activeRecipes = useMemo(
    () =>
      recipes.filter(
        (recipe) =>
          recipe.is_active &&
          recipe.product !== null &&
          Boolean(recipe.product_item_id)
      ),
    [recipes]
  );

  const loadData = useCallback(
    async (signal?: AbortSignal, force = false) => {
      const [ordersResult, recipesResult] = await Promise.all([
        fetchWithClientCache(
          "/api/v1/production-orders",
          async () => {
            const ordersResponse = await fetch("/api/v1/production-orders", {
              method: "GET",
              headers: { Accept: "application/json" },
            });
            const payload = (await ordersResponse.json()) as OrdersResponse;
            if (!ordersResponse.ok || !payload.success) {
              throw new Error(
                payload.message || "Gagal memuat production orders."
              );
            }
            return payload;
          },
          { force }
        ),
        fetchWithClientCache(
          "/api/v1/recipes",
          async () => {
            const recipesResponse = await fetch("/api/v1/recipes", {
              method: "GET",
              headers: { Accept: "application/json" },
            });
            const payload = (await recipesResponse.json()) as RecipesResponse;
            if (!recipesResponse.ok || !payload.success) {
              throw new Error(
                payload.message || "Gagal memuat daftar resep."
              );
            }
            return payload;
          },
          { force }
        ),
      ]);

      if (signal?.aborted) {
        return;
      }

      setOrders(
        Array.isArray(ordersResult.data) ? ordersResult.data : []
      );

      setRecipes(
        Array.isArray(recipesResult.data)
          ? recipesResult.data.filter((recipe) => recipe.is_active)
          : []
      );

      setError(null);
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();

    async function initialize() {
      try {
        await loadData(controller.signal);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Terjadi kesalahan saat memuat data."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void initialize();

    return () => controller.abort();
  }, [loadData]);

  const visibleOrders = useMemo(() => {
    const activeStatuses = new Set([
      "upcoming",
      "planned",
      "in_progress",
    ]);

    return orders
      .filter((order) => activeStatuses.has(order.status))
      .sort(
        (a, b) =>
          new Date(a.production_start_at).getTime() -
          new Date(b.production_start_at).getTime()
      )
      .slice(0, 5);
  }, [orders]);

  async function handleRefresh() {
    setIsRefreshing(true);
    setError(null);
    setOrderActionError(null);

    try {
      await loadData(undefined, true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memperbarui data."
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  async function executeOrderAction({ order, type }: PendingOrderAction) {
    if (actingOrderId) return;

    setPendingAction(null);
    setActingOrderId(order.id);
    setOrderActionError(null);
    setSuccessMessage(null);

    const endpoint = `/api/v1/production-orders/${encodeURIComponent(order.id)}/${type}`;
    const fallbackError: Record<OrderActionType, string> = {
      start: "Gagal memulai produksi. Silakan coba lagi.",
      complete: "Gagal menyelesaikan produksi. Silakan coba lagi.",
      cancel: "Gagal membatalkan jadwal produksi. Silakan coba lagi.",
    };

    let succeeded = false;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json" },
      });

      const result = (await response.json()) as OrderActionResponse;

      if (!response.ok || !result.success) {
        throw new Error(result.message || fallbackError[type]);
      }

      succeeded = true;
      invalidateClientCache("/api/v1/production-orders");
      if (type !== "cancel") {
        invalidateClientCache("/api/v1/items");
      }

      const defaultSuccess: Record<OrderActionType, string> = {
        start: result.data?.already_started
          ? "Production order ini sudah berstatus In Progress."
          : "Produksi berhasil dimulai. Stok bahan baku telah diproses.",
        complete: result.data?.already_completed
          ? "Production order ini sudah berstatus Completed."
          : "Produksi selesai. Stok produk jadi telah ditambahkan.",
        cancel: "Jadwal produksi berhasil dibatalkan.",
      };

      setSuccessMessage(result.message || defaultSuccess[type]);

      try {
        await loadData(undefined, true);
      } catch {
        setOrderActionError(
          "Status order berhasil diubah, tetapi daftar gagal diperbarui. Tekan tombol refresh."
        );
      }
    } catch (err) {
      setOrderActionError(
        err instanceof Error ? err.message : fallbackError[type]
      );
    } finally {
      setActingOrderId(null);
      if (!succeeded) {
        setSuccessMessage(null);
      }
    }
  }

  function openCreateDialog() {
    setProductionStartAt(createDefaultStartDate());
    setDueAt(createDefaultDueDate());
    setNotes("");
    setFormItems([createEmptyFormItem()]);
    setFormError(null);
    setSuccessMessage(null);
    setIsDialogOpen(true);
  }

  function closeCreateDialog() {
    if (isSubmitting) return;

    setIsDialogOpen(false);
    setFormError(null);
  }

  function addFormItem() {
    setFormItems((current) => [
      ...current,
      createEmptyFormItem(),
    ]);
  }

  function removeFormItem(id: string) {
    setFormItems((current) =>
      current.length > 1
        ? current.filter((item) => item.id !== id)
        : current
    );
  }

  function updateFormItem(
    id: string,
    field: "recipeId" | "quantity",
    value: string
  ) {
    setFormItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      )
    );
  }

  async function handleCreateOrder(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const startDate = new Date(productionStartAt);
    const dueDate = new Date(dueAt);

    if (
      !productionStartAt ||
      !dueAt ||
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(dueDate.getTime())
    ) {
      setFormError("Tanggal mulai dan tenggat harus diisi.");
      return;
    }

    if (dueDate < startDate) {
      setFormError(
        "Tenggat produksi tidak boleh lebih awal dari waktu mulai."
      );
      return;
    }

    if (notes.trim().length > 1000) {
      setFormError("Catatan maksimal 1000 karakter.");
      return;
    }

    if (formItems.length === 0) {
      setFormError("Tambahkan minimal satu produk.");
      return;
    }

    const normalizedItems: {
      product_item_id: string;
      recipe_id: string;
      quantity: number;
    }[] = [];

    for (const item of formItems) {
      const recipe = activeRecipes.find(
        (candidate) => candidate.id === item.recipeId
      );

      const quantity = Number(item.quantity);

      if (!recipe) {
        setFormError("Pilih resep untuk setiap produk.");
        return;
      }

      if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        quantity > 2_147_483_647
      ) {
        setFormError(
          "Jumlah produksi harus berupa bilangan bulat positif."
        );
        return;
      }

      normalizedItems.push({
        product_item_id: recipe.product_item_id,
        recipe_id: recipe.id,
        quantity,
      });
    }

    const productIds = normalizedItems.map(
      (item) => item.product_item_id
    );

    if (new Set(productIds).size !== productIds.length) {
      setFormError(
        "Produk yang sama tidak boleh ditambahkan lebih dari satu kali."
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/v1/production-orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          production_start_at: startDate.toISOString(),
          due_at: dueDate.toISOString(),
          notes: notes.trim() || null,
          items: normalizedItems,
        }),
      });

      const result =
        (await response.json()) as CreateOrderResponse;

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Gagal membuat production order."
        );
      }

      invalidateClientCache("/api/v1/production-orders");
      setIsDialogOpen(false);
      setSuccessMessage("Production order berhasil dibuat.");

      await loadData(undefined, true);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat membuat production order."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <section
        aria-labelledby="upcoming-production-heading"
        className={[
          "po-panel flex h-full w-full min-w-0 flex-col",
          "space-y-4 rounded-[22px] p-4 sm:p-5",
        ].join(" ")}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#8fa58a]/15 text-[#536d50]">
              <CalendarClock aria-hidden="true" className="size-5" />
            </div>

            <h2
              id="upcoming-production-heading"
              className="text-lg font-semibold tracking-tight text-[#343b32]"
            >
              Jadwal Produksi
            </h2>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading || isRefreshing}
            aria-label="Refresh production orders"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#8fa58a]/25 bg-white/65 text-[#536d50] transition-colors hover:bg-[#8fa58a]/10 disabled:opacity-50"
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        {/* Success message */}
        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            {successMessage}
          </div>
        )}

        {/* Error */}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50/70 p-3"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-red-600"
              />

              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-red-700">
                  {error}
                </p>

                <button
                  type="button"
                  onClick={handleRefresh}
                  className="mt-2 text-xs font-semibold text-red-800 hover:underline"
                >
                  Coba lagi
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Loading */}
        {isLoading && <OrderSkeleton />}

        {/* Empty state */}
        {!isLoading && !error && visibleOrders.length === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center rounded-[20px] border border-dashed border-[#8fa58a]/30 bg-white/35 px-4 py-9 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-[#eedcc7]/60 text-[#536d50]">
              <CalendarClock aria-hidden="true" className="size-6" />
            </div>

            <h3 className="mt-3 text-sm font-semibold text-[#343b32]">
              Belum ada jadwal produksi
            </h3>

            <p className="mx-auto mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
              Production order yang dibuat akan muncul di sini.
            </p>
          </div>
        )}

        {orderActionError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs leading-relaxed text-red-700"
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{orderActionError}</span>
          </div>
        )}

        {/* Order list */}
        {!isLoading && !error && visibleOrders.length > 0 && (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {visibleOrders.map((order) => (
              <article
                key={order.id}
                className="group min-w-0 rounded-[20px] border border-[#8fa58a]/15 bg-white/45 p-4 transition-all duration-200 hover:border-[#8fa58a]/35 hover:bg-white/70 hover:shadow-[0_8px_24px_rgba(52,59,50,0.05)]"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#343b32]">
                      Batch #{order.id.slice(0, 6).toUpperCase()}
                    </p>

                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {order.items.length} produk
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-semibold ${getStatusClass(
                      order.status
                    )}`}
                  >
                    {getStatusLabel(order.status)}
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  {order.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex min-w-0 items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-xs font-semibold text-[#343b32]">
                          {item.product?.name ??
                            item.recipe?.name ??
                            "Produk"}
                        </p>

                        {item.recipe && (
                          <p className="mt-0.5 break-words text-[10px] text-muted-foreground">
                            Resep: {item.recipe.name}
                          </p>
                        )}
                      </div>

                      <p className="shrink-0 rounded-lg bg-[#8fa58a]/10 px-2 py-1 text-xs font-semibold tabular-nums text-[#536d50]">
                        {formatNumber(item.quantity)}{" "}
                        {item.product?.unit ?? "unit"}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#8fa58a]/15 pt-3 sm:grid-cols-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Clock3
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-[#789072]"
                    />

                    <div className="min-w-0">
                      <p className="text-[10px] text-muted-foreground">
                        Mulai produksi
                      </p>

                      <p className="mt-0.5 break-words text-[11px] font-medium leading-relaxed text-[#536d50]">
                        {formatDateTime(order.production_start_at)}
                      </p>
                    </div>
                  </div>

                  <div className="flex min-w-0 items-start gap-2">
                    <CalendarClock
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-[#789072]"
                    />

                    <div className="min-w-0">
                      <p className="text-[10px] text-muted-foreground">
                        Tenggat
                      </p>

                      <p className="mt-0.5 break-words text-[11px] font-medium leading-relaxed text-[#536d50]">
                        {formatDateTime(order.due_at)}
                      </p>
                    </div>
                  </div>
                </div>

                {order.notes && (
                  <p className="mt-3 break-words rounded-xl bg-[#faf7f0] px-3 py-2 text-[11px] leading-relaxed text-[#788174]">
                    {order.notes}
                  </p>
                )}

                {order.status === "planned" && (
                  <div className="mt-4 flex items-center gap-2 border-t border-[#8fa58a]/15 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ order, type: "start" })
                      }
                      disabled={actingOrderId !== null || isRefreshing}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#536d50] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#435a40] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#536d50] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {actingOrderId === order.id ? (
                        <>
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-4 animate-spin"
                          />
                          Memproses...
                        </>
                      ) : (
                        <>
                          <Play aria-hidden="true" className="size-3.5" />
                          Start Production
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ order, type: "cancel" })
                      }
                      disabled={actingOrderId !== null || isRefreshing}
                      aria-label={`Batalkan batch ${order.id.slice(0, 6).toUpperCase()}`}
                      className="inline-flex min-h-10 items-center justify-center rounded-xl border border-red-200 bg-white/75 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Batalkan
                    </button>
                  </div>
                )}

                {order.status === "in_progress" && (
                  <div className="mt-4 border-t border-[#8fa58a]/15 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ order, type: "complete" })
                      }
                      disabled={actingOrderId !== null || isRefreshing}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#536d50]/25 bg-[#eef4eb] px-3 py-2 text-xs font-semibold text-[#3f593c] transition-colors hover:bg-[#e1ecdc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#536d50] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {actingOrderId === order.id ? (
                        <>
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-4 animate-spin"
                          />
                          Menyelesaikan...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 aria-hidden="true" className="size-3.5" />
                          Selesaikan Produksi
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}

        {/* Footer */}
        <div className="mt-auto border-t border-[#8fa58a]/15 pt-4">
          <button
            type="button"
            onClick={openCreateDialog}
            disabled={isLoading}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#536d50] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#435a40] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#536d50] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus aria-hidden="true" className="size-4" />
            Buat Jadwal Produksi
          </button>
        </div>
      </section>

      {/* Create order dialog */}
      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeCreateDialog();
          }
        }}
      >
        <DialogContent
          showCloseButton={!isSubmitting}
          className="max-w-xl gap-0 overflow-hidden rounded-[24px] border border-white/50 bg-[#faf8f2] p-0 shadow-[0_24px_80px_rgba(30,40,30,0.2)] sm:max-w-xl"
        >
          <DialogHeader className="flex-row items-start gap-3 border-b border-[#8fa58a]/15 p-5 pr-12 text-left sm:p-6 sm:pr-12">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#8fa58a]/15 text-[#536d50]">
              <CalendarClock aria-hidden="true" className="size-5" />
            </div>

            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold text-[#343b32]">
                Buat Jadwal Produksi
              </DialogTitle>

              <DialogDescription className="mt-1 text-xs leading-relaxed text-[#677260]">
                Atur produk dan jadwal produksi.
              </DialogDescription>
            </div>
          </DialogHeader>

          <form
            onSubmit={handleCreateOrder}
            className="max-h-[75vh] space-y-5 overflow-y-auto p-5 sm:p-6"
          >
              {/* Schedule */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <label
                    htmlFor="production-start"
                    className="text-xs font-semibold text-[#536d50]"
                  >
                    Mulai Produksi
                  </label>

                  <input
                    id="production-start"
                    type="datetime-local"
                    required
                    value={productionStartAt}
                    onChange={(event) =>
                      setProductionStartAt(event.target.value)
                    }
                    className="min-h-11 w-full min-w-0 rounded-xl border border-[#8fa58a]/25 bg-white/75 px-3 py-2 text-xs text-[#343b32] outline-none focus:border-[#536d50] focus:ring-2 focus:ring-[#8fa58a]/15"
                  />
                </div>

                <div className="min-w-0 space-y-2">
                  <label
                    htmlFor="production-due"
                    className="text-xs font-semibold text-[#536d50]"
                  >
                    Tenggat Produksi
                  </label>

                  <input
                    id="production-due"
                    type="datetime-local"
                    required
                    value={dueAt}
                    onChange={(event) => setDueAt(event.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-xl border border-[#8fa58a]/25 bg-white/75 px-3 py-2 text-xs text-[#343b32] outline-none focus:border-[#536d50] focus:ring-2 focus:ring-[#8fa58a]/15"
                  />
                </div>
              </div>

              {/* Product list */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#343b32]">
                      Production Items
                    </h3>

                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Pilih resep dan jumlah produk.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={addFormItem}
                    className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#8fa58a]/30 bg-white/70 px-3 py-2 text-xs font-semibold text-[#536d50] transition-colors hover:bg-[#8fa58a]/10"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    Tambah
                  </button>
                </div>

                {formItems.map((item, index) => {
                  const selectedRecipe = activeRecipes.find(
                    (recipe) => recipe.id === item.recipeId
                  );

                  const otherSelectedProductIds = formItems
                    .filter((candidate) => candidate.id !== item.id)
                    .map((candidate) => {
                      const recipe = activeRecipes.find(
                        (entry) => entry.id === candidate.recipeId
                      );

                      return recipe?.product_item_id;
                    })
                    .filter(Boolean);

                  const availableRecipes = activeRecipes.filter(
                    (recipe) =>
                      !otherSelectedProductIds.includes(
                        recipe.product_item_id
                      )
                  );

                  return (
                    <div
                      key={item.id}
                      className="space-y-3 rounded-2xl border border-[#8fa58a]/20 bg-white/55 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-[#536d50]">
                          Produk {index + 1}
                        </p>

                        {formItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeFormItem(item.id)}
                            aria-label={`Hapus produk ${index + 1}`}
                            className="flex size-8 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-50"
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px]">
                        <div className="min-w-0 space-y-2">
                          <label
                            htmlFor={`recipe-${item.id}`}
                            className="text-[11px] font-medium text-[#788174]"
                          >
                            Resep / Produk
                          </label>

                          <select
                            id={`recipe-${item.id}`}
                            required
                            value={item.recipeId}
                            onChange={(event) =>
                              updateFormItem(
                                item.id,
                                "recipeId",
                                event.target.value
                              )
                            }
                            className="min-h-11 w-full min-w-0 rounded-xl border border-[#8fa58a]/25 bg-white px-3 py-2 text-xs text-[#343b32] outline-none focus:border-[#536d50] focus:ring-2 focus:ring-[#8fa58a]/15"
                          >
                            <option value="">Pilih resep</option>

                            {availableRecipes.map((recipe) => (
                              <option key={recipe.id} value={recipe.id}>
                                {recipe.product?.name ?? recipe.name}
                                {" — "}
                                {recipe.name}
                              </option>
                            ))}
                          </select>

                          {selectedRecipe && (
                            <p className="text-[10px] leading-relaxed text-muted-foreground">
                              Hasil resep:{" "}
                              {formatNumber(selectedRecipe.yield_quantity)}{" "}
                              {selectedRecipe.yield_unit}
                            </p>
                          )}
                        </div>

                        <div className="min-w-0 space-y-2">
                          <label
                            htmlFor={`quantity-${item.id}`}
                            className="text-[11px] font-medium text-[#788174]"
                          >
                            Jumlah
                          </label>

                          <input
                            id={`quantity-${item.id}`}
                            type="number"
                            min="1"
                            max="2147483647"
                            step="1"
                            required
                            value={item.quantity}
                            onChange={(event) =>
                              updateFormItem(
                                item.id,
                                "quantity",
                                event.target.value
                              )
                            }
                            className="min-h-11 w-full min-w-0 rounded-xl border border-[#8fa58a]/25 bg-white px-3 py-2 text-xs text-[#343b32] outline-none focus:border-[#536d50] focus:ring-2 focus:ring-[#8fa58a]/15"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                {activeRecipes.length === 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-800">
                    Belum ada resep aktif dengan produk yang terhubung.
                    Tambahkan atau aktifkan resep terlebih dahulu.
                  </div>
                )}
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <label
                  htmlFor="production-notes"
                  className="text-xs font-semibold text-[#536d50]"
                >
                  Catatan
                  <span className="ml-1 font-normal text-muted-foreground">
                    (Opsional)
                  </span>
                </label>

                <textarea
                  id="production-notes"
                  rows={3}
                  maxLength={1000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Tambahkan catatan produksi..."
                  className="w-full resize-y rounded-xl border border-[#8fa58a]/25 bg-white/75 px-3 py-2.5 text-xs leading-relaxed text-[#343b32] outline-none placeholder:text-[#92998d] focus:border-[#536d50] focus:ring-2 focus:ring-[#8fa58a]/15"
                />

                <p className="text-right text-[10px] text-muted-foreground">
                  {notes.length}/1000
                </p>
              </div>

              {/* Stock information */}
              <div className="rounded-xl border border-[#8fa58a]/20 bg-[#8fa58a]/10 p-3">
                <p className="text-xs leading-relaxed text-[#536d50]">
                  Stok bahan baku baru dipotong saat produksi dimulai.
                </p>
              </div>

              {/* Form error */}
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs leading-relaxed text-red-700"
                >
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span>{formError}</span>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col-reverse gap-2 border-t border-[#8fa58a]/15 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeCreateDialog}
                  disabled={isSubmitting}
                  className="min-h-11 rounded-xl border border-[#8fa58a]/25 bg-white/70 px-4 py-2.5 text-sm font-semibold text-[#536d50] transition-colors hover:bg-white disabled:opacity-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || activeRecipes.length === 0}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#536d50] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#435a40] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <LoaderCircle
                        aria-hidden="true"
                        className="size-4 animate-spin"
                      />
                      Menyimpan...
                    </>
                  ) : (
                    <>
                      <Plus aria-hidden="true" className="size-4" />
                      Buat Order
                    </>
                  )}
                </button>
              </div>
            </form>
        </DialogContent>
      </Dialog>

      {/* Confirmation dialog */}
      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !actingOrderId) {
            setPendingAction(null);
          }
        }}
      >
        <AlertDialogContent className="rounded-[24px] border border-white/60 bg-[#faf8f2]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#343b32]">
              {pendingAction?.type === "start"
                ? `Mulai Batch #${pendingAction.order.id.slice(0, 6).toUpperCase()}?`
                : pendingAction?.type === "complete"
                  ? `Selesaikan Batch #${pendingAction.order.id.slice(0, 6).toUpperCase()}?`
                  : `Batalkan Batch #${pendingAction?.order.id.slice(0, 6).toUpperCase()}?`}
            </AlertDialogTitle>

            <AlertDialogDescription className="text-xs leading-relaxed text-[#677260]">
              {pendingAction?.type === "start"
                ? "Stok bahan baku akan langsung dipotong sesuai komposisi resep untuk order ini."
                : pendingAction?.type === "complete"
                  ? "Status order akan berubah menjadi Completed dan stok produk jadi hasil produksi akan ditambahkan ke inventory."
                  : "Jadwal produksi akan dibatalkan. Stok bahan baku belum terpotong karena produksi belum dimulai."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={actingOrderId !== null}
              className="rounded-xl border-[#8fa58a]/25 bg-white/75 text-[#536d50]"
            >
              Kembali
            </AlertDialogCancel>

            <AlertDialogAction
              disabled={actingOrderId !== null}
              onClick={() => {
                if (pendingAction) {
                  void executeOrderAction(pendingAction);
                }
              }}
              className={
                pendingAction?.type === "cancel"
                  ? "rounded-xl bg-red-600 text-white hover:bg-red-700"
                  : "rounded-xl bg-[#536d50] text-white hover:bg-[#435a40]"
              }
            >
              {pendingAction?.type === "start"
                ? "Ya, Mulai Produksi"
                : pendingAction?.type === "complete"
                  ? "Ya, Selesaikan"
                  : "Ya, Batalkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
