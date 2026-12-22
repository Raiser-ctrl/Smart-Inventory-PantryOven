
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type TransitionEvent as ReactTransitionEvent,
} from "react";
import {
  AlertCircle,
  ArrowLeft,
  ChefHat,
  LoaderCircle,
  Package,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import { formatInteger as formatNumber } from "@/lib/format";
import Link from "next/link";
import {
  fetchWithClientCache,
  invalidateClientCache,
} from "@/lib/client-cache";

type InventoryItem = {
  id: string;
  name: string;
  category: "raw_material" | "finished_product";
  unit: string;
  current_stock: number;
};

type RecipeIngredient = {
  id?: string;
  raw_material_item_id: string;
  quantity: number;
  unit: "gram" | "ml" | "pcs";
  notes?: string | null;
  raw_material?: {
    id: string;
    name: string;
    unit?: string;
  } | null;
};

type Recipe = {
  id: string;
  product_item_id: string;
  name: string;
  description?: string | null;
  source_type?: string | null;
  yield_quantity: number;
  yield_unit: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string | null;
  product?: {
    id?: string;
    name: string;
    unit?: string;
  } | null;
  recipe_ingredients?: RecipeIngredient[];
};

type RecipeResponse = {
  success: boolean;
  message?: string;
  data: Recipe[];
};

type InventoryResponse = {
  success: boolean;
  message?: string;
  data: InventoryItem[];
};

type CreateRecipeResponse = {
  success: boolean;
  message?: string;
  data?: {
    id: string;
    ingredient_count: number;
  };
};

type IngredientForm = {
  id: string;
  raw_material_item_id: string;
  quantity: string;
  unit: "gram" | "ml" | "pcs";
  notes: string;
};

type RecipeWorkspaceProps = {
  initialRecipeId: string;
  role?: "admin" | "staff";
};

const INGREDIENT_UNITS: IngredientForm["unit"][] = [
  "gram",
  "ml",
  "pcs",
];

const ROULETTE_COLORS = [
  "#EEDCC7",
  "#DCE6D7",
  "#F3E8D8",
  "#E4D5C5",
  "#D5E0D0",
  "#F0DFCB",
  "#E8DCCF",
  "#D9E4D5",
];

const createEmptyIngredient = (): IngredientForm => ({
  id:
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random()}`,
  raw_material_item_id: "",
  quantity: "",
  unit: "gram",
  notes: "",
});

function recipeToFormIngredients(recipe?: Recipe | null): IngredientForm[] {
  const rows = recipe?.recipe_ingredients ?? [];
  if (rows.length === 0) {
    return [createEmptyIngredient()];
  }
  return rows.map((row) => ({
    id:
      row.id ||
      (globalThis.crypto?.randomUUID?.() ??
        `${row.raw_material_item_id}-${Math.random()}`),
    raw_material_item_id: row.raw_material_item_id,
    quantity: String(row.quantity),
    unit: INGREDIENT_UNITS.includes(row.unit) ? row.unit : "gram",
    notes: row.notes ?? "",
  }));
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function getRecipeLabel(recipe: Recipe) {
  return recipe.product?.name || recipe.name;
}

function getPoint(
  centerX: number,
  centerY: number,
  radius: number,
  angle: number,
) {
  const radians = (angle * Math.PI) / 180;

  return {
    x: centerX + radius * Math.cos(radians),
    y: centerY + radius * Math.sin(radians),
  };
}

function getSectorPath(
  centerX: number,
  centerY: number,
  radius: number,
  startAngle: number,
  endAngle: number,
) {
  const start = getPoint(
    centerX,
    centerY,
    radius,
    startAngle,
  );

  const end = getPoint(
    centerX,
    centerY,
    radius,
    endAngle,
  );

  const largeArc = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${centerX} ${centerY}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

function normalizeAngle(angle: number) {
  return ((angle % 360) + 360) % 360;
}

function getShortestAngleDifference(
  current: number,
  target: number,
) {
  return ((target - current + 540) % 360) - 180;
}

function getClockwiseAngleDifference(
  current: number,
  target: number,
) {
  return normalizeAngle(target - current);
}

/* =========================================================
   RECIPE ROULETTE — FULL 360 DEGREE
========================================================= */

function RecipeRoulette({
  recipes,
  selectedIndex,
  onSelect,
}: {
  recipes: Recipe[];
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  const count = recipes.length;
  const sliceAngle = count > 0 ? 360 / count : 360;

  const center = 220;
  const radius = 190;

  const rotationRef = useRef(0);

  const dragRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    startRotation: 0,
    moved: false,
  });

  const spinTargetRef = useRef<number | null>(null);

  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);

  const getTargetRotation = useCallback(
    (index: number) => {
      const middleAngle =
        -90 + (index + 0.5) * sliceAngle;

      return -90 - middleAngle;
    },
    [sliceAngle],
  );

  const getNearestIndex = useCallback(
    (angle: number) => {
      if (count <= 1) return 0;

      let nearestIndex = 0;
      let nearestDistance = Infinity;

      for (let index = 0; index < count; index += 1) {
        const target = getTargetRotation(index);

        const difference = Math.abs(
          getShortestAngleDifference(
            normalizeAngle(angle),
            normalizeAngle(target),
          ),
        );

        if (difference < nearestDistance) {
          nearestDistance = difference;
          nearestIndex = index;
        }
      }

      return nearestIndex;
    },
    [count, getTargetRotation],
  );

  useEffect(() => {
    if (count === 0 || isDragging || isSpinning) return;

    const safeIndex = Math.min(
      Math.max(selectedIndex, 0),
      count - 1,
    );

    const target = getTargetRotation(safeIndex);

    const difference = getShortestAngleDifference(
      normalizeAngle(rotationRef.current),
      normalizeAngle(target),
    );

    const nextRotation = rotationRef.current + difference;

    rotationRef.current = nextRotation;
    setRotation(nextRotation);
  }, [
    count,
    selectedIndex,
    getTargetRotation,
    isDragging,
    isSpinning,
  ]);

  const handleSpin = () => {
    if (count <= 1 || isSpinning || isDragging) return;

    const targetIndex = Math.floor(Math.random() * count);

    const targetRotation = getTargetRotation(targetIndex);

    const current = rotationRef.current;

    const remainingRotation = getClockwiseAngleDifference(
      normalizeAngle(current),
      normalizeAngle(targetRotation),
    );

    const fullRotations = 5 * 360;

    const finalRotation =
      current + fullRotations + remainingRotation;

    spinTargetRef.current = targetIndex;

    setIsSpinning(true);

    rotationRef.current = finalRotation;
    setRotation(finalRotation);
  };

  const handleTransitionEnd = (
    event: ReactTransitionEvent<SVGGElement>,
  ) => {
    if (
      event.propertyName !== "transform" ||
      !isSpinning ||
      spinTargetRef.current === null
    ) {
      return;
    }

    const targetIndex = spinTargetRef.current;

    spinTargetRef.current = null;
    setIsSpinning(false);

    onSelect(targetIndex);
  };

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (count <= 1 || isSpinning) return;

    event.preventDefault();

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startRotation: rotationRef.current,
      moved: false,
    };

    setIsDragging(true);

    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (
      !isDragging ||
      dragRef.current.pointerId !== event.pointerId
    ) {
      return;
    }

    const deltaX = event.clientX - dragRef.current.startX;
    const deltaY = event.clientY - dragRef.current.startY;

    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) {
      dragRef.current.moved = true;
    }

    const nextRotation =
      dragRef.current.startRotation +
      deltaX * 0.8 -
      deltaY * 0.35;

    rotationRef.current = nextRotation;
    setRotation(nextRotation);
  };

  const finishDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (dragRef.current.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - dragRef.current.startX;
    const deltaY = event.clientY - dragRef.current.startY;

    const finalRotation =
      dragRef.current.startRotation +
      deltaX * 0.8 -
      deltaY * 0.35;

    rotationRef.current = finalRotation;

    if (dragRef.current.moved) {
      onSelect(getNearestIndex(finalRotation));
    }

    dragRef.current.pointerId = -1;
    setIsDragging(false);

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handlePointerCancel = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (dragRef.current.pointerId !== event.pointerId) return;

    dragRef.current.pointerId = -1;
    setIsDragging(false);

    onSelect(getNearestIndex(rotationRef.current));
  };

  const resetRoulette = () => {
    if (isSpinning || isDragging || count === 0) return;

    const target = getTargetRotation(0);

    const difference = getShortestAngleDifference(
      normalizeAngle(rotationRef.current),
      normalizeAngle(target),
    );

    const nextRotation = rotationRef.current + difference;

    rotationRef.current = nextRotation;
    setRotation(nextRotation);

    onSelect(0);
  };

  if (count === 0) return null;

  const selectedRecipe = recipes[selectedIndex] ?? recipes[0];

  const fontSize =
    count > 24
      ? 7
      : count > 16
        ? 8
        : count > 10
          ? 9
          : count > 7
            ? 10
            : count > 5
              ? 11
              : 13;

  const labelRadius =
    count > 16
      ? radius * 0.72
      : count > 10
        ? radius * 0.68
        : radius * 0.65;

  const maxLabelLength = count > 12 ? 9 : count > 7 ? 13 : 17;

  return (
    <section className="po-panel overflow-hidden p-5 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="rounded-full bg-[#EEDCC7] p-2 text-[#76543B]">
              <Utensils size={17} />
            </span>

            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#8A7968]">
              Recipe selector
            </span>
          </div>

          <h2 className="text-lg font-semibold text-[#343B32]">
            Recipe Roulette
          </h2>

          <p className="mt-1 text-sm text-[#8A8176]">
            {isSpinning
              ? "Roda sedang berputar..."
              : `${count} resep tersedia untuk dipilih.`}
          </p>
        </div>

        <button
          type="button"
          onClick={resetRoulette}
          disabled={isSpinning || isDragging}
          title="Reset pilihan"
          aria-label="Reset roulette"
          className="po-interactive rounded-xl border border-[#E8E0D5] p-2 text-[#7C756A] transition hover:bg-[#F5F0E8] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw size={16} />
        </button>
      </div>

      <div
        className={[
          "relative mx-auto w-full max-w-[440px]",
          "select-none touch-none",
          isSpinning
            ? "cursor-wait"
            : isDragging
              ? "cursor-grabbing"
              : "cursor-grab",
        ].join(" ")}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={handlePointerCancel}
      >
        <svg
          viewBox="0 0 440 440"
          className="block w-full"
          role="img"
          aria-label={`Recipe roulette dengan ${count} pilihan resep`}
        >
          <defs>
            <filter id="rouletteShadow">
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="4"
                floodColor="#78634D"
                floodOpacity="0.13"
              />
            </filter>
          </defs>

          <circle
            cx={center}
            cy={center}
            r={radius + 5}
            fill="#FFFDF8"
            stroke="#E8DED0"
            strokeWidth="2"
          />

          <g
            transform={`rotate(${rotation} ${center} ${center})`}
            onTransitionEnd={handleTransitionEnd}
            style={{
              transition: isDragging
                ? "none"
                : isSpinning
                  ? "transform 5.2s cubic-bezier(0.12, 0.75, 0.12, 1)"
                  : "transform 420ms cubic-bezier(.2,.8,.2,1)",
            }}
          >
            {recipes.map((recipe, index) => {
              const startAngle = -90 + index * sliceAngle;
              const endAngle = startAngle + sliceAngle;
              const middleAngle = startAngle + sliceAngle / 2;

              const textPosition = getPoint(
                center,
                center,
                labelRadius,
                middleAngle,
              );

              const isSelected =
                index === selectedIndex && !isSpinning;

              const label = getRecipeLabel(recipe);

              return (
                <g
                  key={recipe.id}
                  onClick={() => {
                    if (
                      !dragRef.current.moved &&
                      !isDragging &&
                      !isSpinning
                    ) {
                      onSelect(index);
                    }
                  }}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Pilih resep ${label}`}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" ||
                      event.key === " "
                    ) {
                      event.preventDefault();

                      if (!isSpinning && !isDragging) {
                        onSelect(index);
                      }
                    }
                  }}
                >
                  <path
                    d={getSectorPath(
                      center,
                      center,
                      radius,
                      startAngle,
                      endAngle,
                    )}
                    fill={
                      ROULETTE_COLORS[
                        index % ROULETTE_COLORS.length
                      ]
                    }
                    stroke={isSelected ? "#536D50" : "#FFFDF8"}
                    strokeWidth={isSelected ? 3 : 1.5}
                    filter="url(#rouletteShadow)"
                  />

                  <text
                    x={textPosition.x}
                    y={textPosition.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${middleAngle + 90} ${textPosition.x} ${textPosition.y})`}
                    fill="#554B3F"
                    fontSize={fontSize}
                    fontWeight={isSelected ? 700 : 600}
                    pointerEvents="none"
                  >
                    {label.length > maxLabelLength
                      ? `${label.slice(0, maxLabelLength - 1)}…`
                      : label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Penunjuk roda */}
          <path
            d="M 205 4 L 235 4 L 220 34 Z"
            fill="#536D50"
            stroke="#FFFDF8"
            strokeWidth="2"
          />

          {/* Pusat roda */}
          <circle
            cx={center}
            cy={center}
            r="27"
            fill="#FFFDF8"
            stroke="#DCCBB8"
            strokeWidth="3"
          />

          <circle
            cx={center}
            cy={center}
            r="10"
            fill="#8FA58A"
          />
        </svg>
      </div>

      <div className="mt-3 rounded-2xl bg-[#F7F3EB] px-4 py-3 text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#948575]">
          {isSpinning ? "Sedang memilih..." : "Resep terpilih"}
        </p>

        <p className="mt-1 font-semibold text-[#343B32]">
          {isSpinning
            ? "Menentukan resep..."
            : selectedRecipe
              ? getRecipeLabel(selectedRecipe)
              : "-"}
        </p>
      </div>

      <button
        type="button"
        onClick={handleSpin}
        disabled={count <= 1 || isSpinning || isDragging}
        className="po-interactive mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#536D50] px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#435B40] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSpinning ? (
          <>
            <LoaderCircle size={17} className="animate-spin" />
            Memutar roulette...
          </>
        ) : (
          <>
            <Play size={17} fill="currentColor" />
            Spin Roulette
          </>
        )}
      </button>

      <p className="mt-3 text-center text-xs text-[#9A9084]">
        {count > 1
          ? "Tekan Spin Roulette atau geser roda secara manual."
          : "Tambahkan resep lain untuk mengaktifkan roulette."}
      </p>
    </section>
  );
}

/* =========================================================
   RECIPE FORM MODAL (CREATE & EDIT)
========================================================= */

function RecipeFormModal({
  existingRecipes,
  editingRecipe = null,
  onClose,
  onSaved,
}: {
  existingRecipes: Recipe[];
  editingRecipe?: Recipe | null;
  onClose: () => void;
  onSaved: (recipeId: string) => Promise<void>;
}) {
  const isEditing = editingRecipe !== null;

  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const [name, setName] = useState(editingRecipe?.name ?? "");
  const [productItemId, setProductItemId] = useState(
    editingRecipe?.product_item_id ?? "",
  );
  const [description, setDescription] = useState(
    editingRecipe?.description ?? "",
  );
  const [yieldQuantity, setYieldQuantity] = useState(
    editingRecipe ? String(editingRecipe.yield_quantity) : "1",
  );

  const [ingredients, setIngredients] = useState<IngredientForm[]>(() =>
    recipeToFormIngredients(editingRecipe),
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadInventory() {
      try {
        setIsLoadingItems(true);

        const result = await fetchWithClientCache(
          "/api/v1/items",
          async () => {
            const response = await fetch("/api/v1/items", {
              method: "GET",
            });

            const payload =
              (await response.json()) as InventoryResponse;

            if (!response.ok || !payload.success) {
              throw new Error(
                payload.message || "Gagal mengambil data inventaris.",
              );
            }

            return payload;
          },
        );

        if (!controller.signal.aborted) {
          setInventoryItems(result.data ?? []);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Gagal mengambil data inventaris.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingItems(false);
        }
      }
    }

    loadInventory();

    return () => controller.abort();
  }, []);

  const usedProductIds = useMemo(
    () => new Set(existingRecipes.map((recipe) => recipe.product_item_id)),
    [existingRecipes],
  );

  const products = useMemo(
    () =>
      inventoryItems.filter(
        (item) =>
          item.category === "finished_product" &&
          !usedProductIds.has(item.id),
      ),
    [inventoryItems, usedProductIds],
  );

  const rawMaterials = useMemo(
    () =>
      inventoryItems.filter(
        (item) => item.category === "raw_material",
      ),
    [inventoryItems],
  );

  const updateIngredient = (
    index: number,
    field: keyof IngredientForm,
    value: string,
  ) => {
    setIngredients((current) =>
      current.map((ingredient, ingredientIndex) =>
        ingredientIndex === index
          ? { ...ingredient, [field]: value }
          : ingredient,
      ),
    );
  };

  const addIngredient = () => {
    setIngredients((current) => [
      ...current,
      createEmptyIngredient(),
    ]);
  };

  const removeIngredient = (index: number) => {
    setIngredients((current) =>
      current.length <= 1
        ? current
        : current.filter(
            (_, ingredientIndex) => ingredientIndex !== index,
          ),
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    const normalizedName = name.trim();
    const normalizedYield = Number(yieldQuantity);

    if (!normalizedName) {
      setError("Nama resep wajib diisi.");
      return;
    }

    if (!isEditing && !productItemId) {
      setError("Pilih produk yang akan dibuat.");
      return;
    }

    if (
      !Number.isSafeInteger(normalizedYield) ||
      normalizedYield <= 0
    ) {
      setError(
        "Jumlah hasil produksi harus berupa bilangan bulat positif.",
      );
      return;
    }

    if (ingredients.length === 0) {
      setError("Tambahkan minimal satu bahan baku.");
      return;
    }

    const normalizedIngredients = ingredients.map((ingredient) => ({
      raw_material_item_id: ingredient.raw_material_item_id,
      quantity: Number(ingredient.quantity),
      unit: ingredient.unit,
      notes: ingredient.notes.trim(),
    }));

    const hasInvalidIngredient = normalizedIngredients.some(
      (ingredient) =>
        !ingredient.raw_material_item_id ||
        !Number.isSafeInteger(ingredient.quantity) ||
        ingredient.quantity <= 0,
    );

    if (hasInvalidIngredient) {
      setError(
        "Lengkapi bahan baku dan pastikan jumlahnya bilangan bulat positif.",
      );
      return;
    }

    const materialIds = normalizedIngredients.map(
      (ingredient) => ingredient.raw_material_item_id,
    );

    if (new Set(materialIds).size !== materialIds.length) {
      setError("Bahan baku yang sama tidak boleh ditambahkan dua kali.");
      return;
    }

    const payload = isEditing
      ? {
          name: normalizedName,
          description: description.trim(),
          yield_quantity: normalizedYield,
          ingredients: normalizedIngredients,
        }
      : {
          product_item_id: productItemId,
          name: normalizedName,
          description: description.trim(),
          yield_quantity: normalizedYield,
          ingredients: normalizedIngredients,
        };

    const endpoint = isEditing
      ? `/api/v1/recipes/${encodeURIComponent(editingRecipe.id)}`
      : "/api/v1/recipes";

    try {
      setIsSaving(true);

      const response = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result =
        (await response.json()) as CreateRecipeResponse;

      if (!response.ok || !result.success || !result.data?.id) {
        throw new Error(result.message || "Gagal menyimpan resep.");
      }

      invalidateClientCache("/api/v1/recipes");
      await onSaved(result.data.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat menyimpan resep.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#282D25]/45 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <section className="po-glass flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-[24px] bg-[#FFFEFB] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#EAE2D7] px-5 py-5 sm:px-7">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[#6D8567]">
              <ChefHat size={18} />
              <span className="text-xs font-semibold uppercase tracking-[0.15em]">
                Recipe studio
              </span>
            </div>

            <h2 className="text-xl font-semibold text-[#343B32]">
              {isEditing ? "Edit Resep" : "Tambah Resep Baru"}
            </h2>

            <p className="mt-1 text-sm text-[#8A8176]">
              {isEditing
                ? "Perbarui detail resep dan komposisi bahan bakunya."
                : "Hubungkan produk dengan komposisi bahan bakunya."}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="po-interactive rounded-xl p-2 text-[#81776B] transition hover:bg-[#F3EEE6] disabled:opacity-50"
            aria-label="Tutup form"
          >
            <X size={19} />
          </button>
        </header>

        <form
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="space-y-6 px-5 py-5 sm:px-7">
            {error && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#E8C9BC] bg-[#FBF0EB] p-3 text-sm text-[#9A5544]">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />
                <p>{error}</p>
              </div>
            )}

            {isLoadingItems ? (
              <div className="flex items-center justify-center gap-3 rounded-2xl bg-[#F7F3EB] py-10 text-sm text-[#81776B]">
                <LoaderCircle size={18} className="animate-spin" />
                Memuat data inventaris...
              </div>
            ) : (
              <>
                <section className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#343B32]">
                      Informasi Resep
                    </h3>
                    <p className="mt-1 text-xs text-[#928779]">
                      Informasi dasar produk dan hasil produksinya.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-1.5 sm:col-span-2">
                      <span className="text-sm font-medium text-[#5D574D]">
                        Nama resep
                      </span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={150}
                        required
                        placeholder="Contoh: Chocolate Cookies"
                        className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3.5 py-3 text-sm text-[#343B32] outline-none transition placeholder:text-[#B2A99D] focus:border-[#8FA58A] focus:ring-2 focus:ring-[#8FA58A]/15"
                      />
                    </label>

                    <div className="space-y-1.5 sm:col-span-2">
                      <span className="block text-sm font-medium text-[#5D574D]">
                        Produk jadi
                      </span>
                      {isEditing ? (
                        <div className="rounded-xl border border-[#E5DDD1] bg-[#F7F3EB] px-3.5 py-3 text-sm font-medium text-[#45483F]">
                          {editingRecipe.product?.name ?? "Produk terkait"}
                        </div>
                      ) : (
                        <>
                          <select
                            value={productItemId}
                            onChange={(event) =>
                              setProductItemId(event.target.value)
                            }
                            required
                            className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3.5 py-3 text-sm text-[#343B32] outline-none focus:border-[#8FA58A] focus:ring-2 focus:ring-[#8FA58A]/15"
                          >
                            <option value="">Pilih produk jadi</option>
                            {products.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                              </option>
                            ))}
                          </select>

                          {products.length === 0 && (
                            <p className="text-xs text-[#A36C4B]">
                              Tidak ada produk jadi yang tersedia atau semua
                              produk sudah memiliki resep.
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <label className="space-y-1.5">
                      <span className="text-sm font-medium text-[#5D574D]">
                        Hasil produksi
                      </span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={yieldQuantity}
                        onChange={(event) =>
                          setYieldQuantity(event.target.value)
                        }
                        required
                        className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3.5 py-3 text-sm text-[#343B32] outline-none focus:border-[#8FA58A] focus:ring-2 focus:ring-[#8FA58A]/15"
                      />
                      <span className="block text-xs text-[#9A9084]">
                        Jumlah unit yang dihasilkan per 1 batch resep.
                      </span>
                    </label>

                    <label className="space-y-1.5 sm:col-span-2">
                      <span className="text-sm font-medium text-[#5D574D]">
                        Deskripsi
                      </span>
                      <textarea
                        value={description}
                        onChange={(event) =>
                          setDescription(event.target.value)
                        }
                        maxLength={1000}
                        rows={3}
                        placeholder="Deskripsi singkat resep..."
                        className="w-full resize-y rounded-xl border border-[#E5DDD1] bg-white px-3.5 py-3 text-sm text-[#343B32] outline-none transition placeholder:text-[#B2A99D] focus:border-[#8FA58A] focus:ring-2 focus:ring-[#8FA58A]/15"
                      />
                    </label>
                  </div>
                </section>

                <div className="h-px bg-[#EAE2D7]" />

                <section className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#343B32]">
                        Komposisi Bahan
                      </h3>
                      <p className="mt-1 text-xs text-[#928779]">
                        Masukkan bahan baku yang digunakan dalam resep.
                      </p>
                    </div>

                    <span className="rounded-full bg-[#EAF0E6] px-3 py-1 text-xs font-semibold text-[#587052]">
                      {ingredients.length} bahan
                    </span>
                  </div>

                  {ingredients.map((ingredient, index) => (
                    <div
                      key={ingredient.id}
                      className="rounded-2xl border border-[#E9E1D6] bg-[#FCFAF6] p-4"
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#8A7968]">
                          Bahan {index + 1}
                        </span>

                        <button
                          type="button"
                          onClick={() => removeIngredient(index)}
                          disabled={ingredients.length <= 1}
                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#A66A58] transition hover:bg-[#F8EDE8] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Trash2 size={14} />
                          Hapus
                        </button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1.5 sm:col-span-2">
                          <span className="text-xs font-medium text-[#6D6459]">
                            Bahan baku
                          </span>
                          <select
                            value={ingredient.raw_material_item_id}
                            onChange={(event) =>
                              updateIngredient(
                                index,
                                "raw_material_item_id",
                                event.target.value,
                              )
                            }
                            className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3 py-2.5 text-sm text-[#343B32] outline-none focus:border-[#8FA58A]"
                          >
                            <option value="">Pilih bahan baku</option>
                            {rawMaterials.map((material) => (
                              <option
                                key={material.id}
                                value={material.id}
                              >
                                {material.name} · Stok{" "}
                                {formatNumber(material.current_stock)}{" "}
                                {material.unit}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1.5">
                          <span className="text-xs font-medium text-[#6D6459]">
                            Jumlah
                          </span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={ingredient.quantity}
                            onChange={(event) =>
                              updateIngredient(
                                index,
                                "quantity",
                                event.target.value,
                              )
                            }
                            placeholder="Contoh: 500"
                            className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3 py-2.5 text-sm text-[#343B32] outline-none focus:border-[#8FA58A]"
                          />
                        </label>

                        <label className="space-y-1.5">
                          <span className="text-xs font-medium text-[#6D6459]">
                            Satuan
                          </span>
                          <select
                            value={ingredient.unit}
                            onChange={(event) =>
                              updateIngredient(
                                index,
                                "unit",
                                event.target.value,
                              )
                            }
                            className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3 py-2.5 text-sm text-[#343B32] outline-none focus:border-[#8FA58A]"
                          >
                            {INGREDIENT_UNITS.map((unit) => (
                              <option key={unit} value={unit}>
                                {unit}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1.5 sm:col-span-2">
                          <span className="text-xs font-medium text-[#6D6459]">
                            Catatan (opsional)
                          </span>
                          <input
                            value={ingredient.notes}
                            onChange={(event) =>
                              updateIngredient(
                                index,
                                "notes",
                                event.target.value,
                              )
                            }
                            maxLength={500}
                            placeholder="Contoh: gunakan mentega suhu ruang"
                            className="w-full rounded-xl border border-[#E5DDD1] bg-white px-3 py-2.5 text-sm text-[#343B32] outline-none focus:border-[#8FA58A]"
                          />
                        </label>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={addIngredient}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#B9C8B2] bg-[#F3F6F0] px-4 py-3 text-sm font-semibold text-[#587052] transition hover:bg-[#EAF0E6]"
                  >
                    <Plus size={16} />
                    Tambah Bahan
                  </button>

                  {rawMaterials.length === 0 && (
                    <p className="text-xs text-[#A36C4B]">
                      Belum ada bahan baku. Tambahkan bahan baku terlebih
                      dahulu melalui halaman Inventory.
                    </p>
                  )}
                </section>
              </>
            )}
          </div>

          <footer className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-[#EAE2D7] bg-[#FFFEFB]/95 px-5 py-4 backdrop-blur sm:flex-row sm:justify-end sm:px-7">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-xl border border-[#E5DDD1] px-5 py-2.5 text-sm font-medium text-[#6D6459] transition hover:bg-[#F7F3EB] disabled:opacity-50"
            >
              Batal
            </button>

            <button
              type="submit"
              disabled={
                isSaving ||
                isLoadingItems ||
                products.length === 0 ||
                rawMaterials.length === 0
              }
              className="flex items-center justify-center gap-2 rounded-xl bg-[#536D50] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#435B40] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save size={16} />
                  Simpan Resep
                </>
              )}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

/* =========================================================
   RECIPE INFORMATION
========================================================= */

function RecipeInformation({
  recipe,
  canEdit = false,
  onEdit,
}: {
  recipe: Recipe;
  canEdit?: boolean;
  onEdit?: () => void;
}) {
  const ingredients = recipe.recipe_ingredients ?? [];

  return (
    <section className="po-panel min-w-0 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#EAF0E6] p-2 text-[#587052]">
            <ChefHat size={17} />
          </span>

          <span className="text-xs font-semibold uppercase tracking-[0.15em] text-[#8A7968]">
            Recipe information
          </span>
        </div>

        <div className="flex items-center gap-2">
          {canEdit && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-[#8fa58a]/25 bg-white/75 px-3 py-1 text-xs font-semibold text-[#536d50] transition-colors hover:bg-[#8fa58a]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#536d50]"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              Edit Resep
            </button>
          )}

          <span
            className={[
              "rounded-full px-3 py-1 text-xs font-semibold",
              recipe.is_active
                ? "bg-[#EAF0E6] text-[#587052]"
                : "bg-[#F4EAE4] text-[#9A6650]",
            ].join(" ")}
          >
            {recipe.is_active ? "Active" : "Inactive"}
          </span>
        </div>
      </div>

      <div className="mt-5">
        <p className="text-sm text-[#948575]">Recipe name</p>

        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#343B32]">
          {recipe.name}
        </h2>

        {recipe.product?.name && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#F7F3EB] px-3 py-2 text-sm text-[#6D6459]">
            <Package size={15} />
            {recipe.product.name}
          </div>
        )}

        {recipe.description && (
          <p className="mt-4 text-sm leading-6 text-[#81776B]">
            {recipe.description}
          </p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#F7F3EB] p-4">
          <p className="text-xs text-[#948575]">Hasil produksi</p>

          <p className="mt-1 text-xl font-semibold text-[#343B32]">
            {formatNumber(recipe.yield_quantity)}
          </p>

          <p className="mt-1 text-xs text-[#948575]">
            {recipe.yield_unit}
          </p>
        </div>

        <div className="rounded-2xl bg-[#F7F3EB] p-4">
          <p className="text-xs text-[#948575]">Komposisi</p>

          <p className="mt-1 text-xl font-semibold text-[#343B32]">
            {ingredients.length}
          </p>

          <p className="mt-1 text-xs text-[#948575]">Bahan baku</p>
        </div>
      </div>

      <div className="mt-7">
        <div>
          <h3 className="font-semibold text-[#343B32]">
            Ingredient composition
          </h3>

          <p className="mt-1 text-xs text-[#948575]">
            Komposisi bahan untuk satu kali hasil produksi.
          </p>
        </div>

        {ingredients.length > 0 ? (
          <div className="mt-4 divide-y divide-[#EEE7DD]">
            {ingredients.map((ingredient, index) => (
              <div
                key={
                  ingredient.id ??
                  `${ingredient.raw_material_item_id}-${index}`
                }
                className="flex items-start justify-between gap-4 py-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#45483F]">
                    {ingredient.raw_material?.name ?? "Bahan baku"}
                  </p>

                  {ingredient.notes && (
                    <p className="mt-1 text-xs text-[#948575]">
                      {ingredient.notes}
                    </p>
                  )}
                </div>

                <p className="shrink-0 text-sm font-semibold text-[#536D50]">
                  {formatNumber(ingredient.quantity)} {ingredient.unit}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl bg-[#F7F3EB] p-5 text-center text-sm text-[#948575]">
            Belum ada komposisi bahan untuk resep ini.
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-3 border-t border-[#EEE7DD] pt-5 text-xs text-[#948575] sm:grid-cols-2">
        <div>
          <p>Dibuat pada</p>

          <p className="mt-1 font-medium text-[#6D6459]">
            {formatDate(recipe.created_at)}
          </p>
        </div>

        <div>
          <p>Pembaruan terakhir</p>

          <p className="mt-1 font-medium text-[#6D6459]">
            {formatDate(recipe.updated_at ?? recipe.created_at)}
          </p>
        </div>
      </div>
    </section>
  );
}

/* =========================================================
   RECIPE WORKSPACE
========================================================= */

export default function RecipeWorkspace({
  initialRecipeId,
  role = "staff",
}: RecipeWorkspaceProps) {
  const isAdmin = role === "admin";
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [statusFilter, setStatusFilter] = useState<"active" | "all">("active");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);

  const hasInactiveRecipes = useMemo(
    () => recipes.some((recipe) => !recipe.is_active),
    [recipes],
  );

  const visibleRecipes = useMemo(
    () =>
      statusFilter === "all"
        ? recipes
        : recipes.filter((recipe) => recipe.is_active),
    [recipes, statusFilter],
  );

  const safeSelectedIndex =
    visibleRecipes.length === 0
      ? 0
      : Math.min(selectedIndex, visibleRecipes.length - 1);

  const selectedRecipe = visibleRecipes[safeSelectedIndex] ?? null;

  const refreshRecipes = useCallback(
    async (newRecipeId?: string) => {
      const result = await fetchWithClientCache(
        "/api/v1/recipes",
        async () => {
          const response = await fetch("/api/v1/recipes", {
            method: "GET",
          });

          const payload = (await response.json()) as RecipeResponse;

          if (!response.ok || !payload.success) {
            throw new Error(
              payload.message || "Gagal memperbarui daftar resep.",
            );
          }

          return payload;
        },
        { force: true },
      );

      const fetchedRecipes = result.data ?? [];
      const activeRecipes = fetchedRecipes.filter(
        (recipe) => recipe.is_active,
      );

      setRecipes(fetchedRecipes);

      const pool = statusFilter === "all" ? fetchedRecipes : activeRecipes;
      const targetId = newRecipeId || initialRecipeId || pool[0]?.id;

      const targetIndex = pool.findIndex(
        (recipe) => recipe.id === targetId,
      );

      setSelectedIndex(targetIndex >= 0 ? targetIndex : 0);
      setShowCreateForm(false);
      setEditingRecipe(null);
      setLoadError("");
    },
    [initialRecipeId, statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadRecipes() {
      try {
        setIsLoading(true);
        setLoadError("");

        const result = await fetchWithClientCache(
          "/api/v1/recipes",
          async () => {
            const response = await fetch("/api/v1/recipes", {
              method: "GET",
            });

            const payload = (await response.json()) as RecipeResponse;

            if (!response.ok || !payload.success) {
              throw new Error(
                payload.message || "Gagal mengambil daftar resep.",
              );
            }

            return payload;
          },
        );

        if (controller.signal.aborted) return;

        const fetchedRecipes = result.data ?? [];
        const hasInitialInactive = fetchedRecipes.some(
          (recipe) => recipe.id === initialRecipeId && !recipe.is_active,
        );

        setRecipes(fetchedRecipes);

        if (hasInitialInactive) {
          setStatusFilter("all");
        }

        const pool = hasInitialInactive
          ? fetchedRecipes
          : fetchedRecipes.filter((recipe) => recipe.is_active);

        const initialIndex = pool.findIndex(
          (recipe) => recipe.id === initialRecipeId,
        );

        setSelectedIndex(initialIndex >= 0 ? initialIndex : 0);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setLoadError(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat memuat resep.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadRecipes();

    return () => controller.abort();
  }, [initialRecipeId]);

  const handleRecipeCreated = async (recipeId: string) => {
    try {
      await refreshRecipes(recipeId);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Resep berhasil disimpan, tetapi daftar resep gagal diperbarui.",
      );

      setShowCreateForm(false);
      setEditingRecipe(null);
    }
  };

  const handleRetry = async () => {
    try {
      setIsLoading(true);
      setLoadError("");
      await refreshRecipes();
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Gagal memuat resep.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl">
      <div className="min-w-0">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href="/dashboard"
              className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-[#81776B] transition hover:text-[#536D50]"
            >
              <ArrowLeft size={16} />
              Kembali ke Dashboard
            </Link>

            <div className="flex items-center gap-3">
              <span className="rounded-2xl bg-[#EEDCC7] p-3 text-[#76543B]">
                <ChefHat size={23} />
              </span>

              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#343B32] sm:text-3xl">
                  Recipe Studio
                </h1>

                <p className="mt-1 text-sm text-[#8A8176]">
                  Kelola dan jelajahi resep produk bakery.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasInactiveRecipes && (
              <div
                role="group"
                aria-label="Filter status resep"
                className="inline-flex rounded-xl border border-[#8FA58A]/25 bg-white/60 p-1"
              >
                {(
                  [
                    { value: "active", label: "Aktif" },
                    { value: "all", label: "Semua" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={statusFilter === option.value}
                    onClick={() => {
                      setStatusFilter(option.value);
                      setSelectedIndex(0);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      statusFilter === option.value
                        ? "bg-[#536D50] text-white"
                        : "text-[#536D50] hover:bg-white/80"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="po-interactive flex items-center gap-2 rounded-xl bg-[#536D50] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#435B40]"
              >
                <Plus size={17} />
                Tambah Resep
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="po-panel flex min-h-[360px] flex-col items-center justify-center gap-3">
            <LoaderCircle
              size={28}
              className="animate-spin text-[#71896B]"
            />

            <p className="text-sm text-[#8A8176]">
              Memuat Recipe Studio...
            </p>
          </div>
        ) : loadError ? (
          <div className="po-panel flex min-h-[300px] flex-col items-center justify-center px-5 text-center">
            <span className="rounded-2xl bg-[#F8EDE8] p-3 text-[#A66A58]">
              <AlertCircle size={24} />
            </span>

            <h2 className="mt-4 font-semibold text-[#343B32]">
              Gagal memuat resep
            </h2>

            <p className="mt-2 max-w-md text-sm text-[#8A8176]">
              {loadError}
            </p>

            <button
              type="button"
              onClick={handleRetry}
              className="mt-5 rounded-xl bg-[#536D50] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#435B40]"
            >
              Coba Lagi
            </button>
          </div>
        ) : visibleRecipes.length === 0 ? (
          <div className="po-panel flex min-h-[360px] flex-col items-center justify-center px-5 text-center">
            <span className="rounded-2xl bg-[#F3E8D8] p-4 text-[#8A674B]">
              <Utensils size={28} />
            </span>

            <h2 className="mt-4 text-lg font-semibold text-[#343B32]">
              {hasInactiveRecipes
                ? "Tidak ada resep aktif"
                : "Belum ada resep"}
            </h2>

            <p className="mt-2 max-w-md text-sm leading-6 text-[#8A8176]">
              {hasInactiveRecipes
                ? "Ubah filter ke \"Semua\" untuk melihat resep non-aktif."
                : "Mulai dengan membuat resep pertama dan hubungkan produk jadi dengan bahan baku yang digunakan."}
            </p>

            {hasInactiveRecipes ? (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  setSelectedIndex(0);
                }}
                className="mt-5 rounded-xl bg-[#536D50] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#435B40]"
              >
                Tampilkan Semua Resep
              </button>
            ) : (
              isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="mt-5 flex items-center gap-2 rounded-xl bg-[#536D50] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#435B40]"
                >
                  <Plus size={17} />
                  Buat Resep Pertama
                </button>
              )
            )}
          </div>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
            <RecipeRoulette
              recipes={visibleRecipes}
              selectedIndex={safeSelectedIndex}
              onSelect={setSelectedIndex}
            />

            {selectedRecipe ? (
              <RecipeInformation
                recipe={selectedRecipe}
                canEdit={isAdmin}
                onEdit={() => setEditingRecipe(selectedRecipe)}
              />
            ) : (
              <div className="po-panel flex min-h-[300px] items-center justify-center text-sm text-[#8A8176]">
                Pilih resep untuk melihat detail.
              </div>
            )}
          </div>
        )}
      </div>

      {isAdmin && (showCreateForm || editingRecipe) && (
        <RecipeFormModal
          key={editingRecipe ? `edit-${editingRecipe.id}` : "create"}
          existingRecipes={recipes}
          editingRecipe={editingRecipe}
          onClose={() => {
            setShowCreateForm(false);
            setEditingRecipe(null);
          }}
          onSaved={handleRecipeCreated}
        />
      )}
    </div>
  );
}
