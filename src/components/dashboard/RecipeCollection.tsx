
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Croissant,
  Clock3,
  ChevronLeft,
  ChevronRight,
  Package,
  RefreshCw,
  Search,
  Utensils,
} from "lucide-react";
import { fetchWithClientCache } from "@/lib/client-cache";
import { formatInteger as formatNumber } from "@/lib/format";

export type Recipe = {
  id: string;
  product_item_id: string;
  name: string;
  description: string | null;
  source_type: "template" | "custom";
  yield_quantity: number;
  yield_unit: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  product: {
    id: string;
    name: string;
    unit: string;
    category: string;
  } | null;
  recipe_ingredients: Array<{
    id: string;
    raw_material_item_id: string;
    quantity: number;
    unit: "gram" | "ml" | "pcs";
    notes: string | null;
    raw_material: {
      id: string;
      name: string;
      unit: string;
      category: string;
    } | null;
  }>;
};

type RecipesResponse = {
  success: boolean;
  message?: string;
  data?: Recipe[];
};

type RecipeCollectionProps = {
  onSelectRecipe?: (recipe: Recipe) => void;
};

function RecipeCardSkeleton() {
  return (
    <div className="w-full min-w-0 shrink-0 animate-pulse rounded-[22px] border border-white/60 bg-white/50 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="size-11 rounded-2xl bg-[#eedcc7]/70" />
        <div className="h-6 w-20 rounded-full bg-[#eedcc7]/70" />
      </div>

      <div className="mb-2 h-5 w-2/3 rounded-lg bg-[#eedcc7]/70" />
      <div className="mb-4 h-4 w-1/2 rounded-lg bg-[#eedcc7]/50" />

      <div className="flex gap-3">
        <div className="h-11 flex-1 rounded-xl bg-[#eedcc7]/50" />
        <div className="h-11 flex-1 rounded-xl bg-[#eedcc7]/50" />
      </div>
    </div>
  );
}

export default function RecipeCollection({
  onSelectRecipe,
}: RecipeCollectionProps) {
  const router = useRouter();

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const carouselRef = useRef<HTMLDivElement>(null);

  // Fetch recipes
  useEffect(() => {
    const controller = new AbortController();

    async function fetchRecipes() {
      try {
        const result = await fetchWithClientCache(
          "/api/v1/recipes",
          async () => {
            const response = await fetch("/api/v1/recipes", {
              method: "GET",
              headers: {
                Accept: "application/json",
              },
            });

            const payload = (await response.json()) as RecipesResponse;

            if (!response.ok || !payload.success) {
              throw new Error(
                payload.message || "Gagal memuat data resep."
              );
            }

            return payload;
          },
          { force: reloadKey > 0 }
        );

        const recipeData = Array.isArray(result.data) ? result.data : [];

        if (!controller.signal.aborted) {
          setRecipes(recipeData.filter((recipe) => recipe.is_active));
          setError(null);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Terjadi kesalahan saat memuat resep."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void fetchRecipes();

    return () => controller.abort();
  }, [reloadKey]);

  // Search
  const filteredRecipes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    if (!query) return recipes;

    return recipes.filter((recipe) => {
      const recipeName = recipe.name.toLowerCase();
      const productName = recipe.product?.name?.toLowerCase() ?? "";
      const description = recipe.description?.toLowerCase() ?? "";

      return (
        recipeName.includes(query) ||
        productName.includes(query) ||
        description.includes(query)
      );
    });
  }, [recipes, searchQuery]);

  // Carousel navigation state
  function updateScrollButtons() {
    const element = carouselRef.current;

    if (!element) return;

    const maxScrollLeft = element.scrollWidth - element.clientWidth;

    setCanScrollLeft(element.scrollLeft > 4);
    setCanScrollRight(maxScrollLeft - element.scrollLeft > 4);
  }

  useEffect(() => {
    const element = carouselRef.current;

    if (!element || isLoading || error || filteredRecipes.length === 0) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }

    updateScrollButtons();

    const resizeObserver = new ResizeObserver(updateScrollButtons);
    resizeObserver.observe(element);

    if (element.firstElementChild) {
      resizeObserver.observe(element.firstElementChild);
    }

    return () => resizeObserver.disconnect();
  }, [filteredRecipes.length, isLoading, error]);

  // Slide one full card at a time
  function scrollCarousel(direction: "left" | "right") {
    const element = carouselRef.current;

    if (!element) return;

    const distance = element.clientWidth;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    element.scrollBy({
      left: direction === "right" ? distance : -distance,
      behavior: prefersReducedMotion ? "instant" : "smooth",
    });
  }

  function handleRetry() {
    setError(null);
    setIsLoading(true);
    setReloadKey((current) => current + 1);
  }

  function handleSelectRecipe(recipe: Recipe) {
    if (onSelectRecipe) {
      onSelectRecipe(recipe);
      return;
    }

    router.push(`/recipes/${recipe.id}`);
  }

  return (
    <section
      aria-labelledby="recipe-collection-heading"
      className={[
        "po-panel w-full min-w-0 self-start",
        "space-y-4 rounded-[22px] p-4 sm:p-5",
      ].join(" ")}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#eedcc7]/60 text-[#536d50]">
            <Croissant
              aria-hidden="true"
              className="size-5"
              strokeWidth={1.9}
            />
          </div>

          <h2
            id="recipe-collection-heading"
            className="text-lg font-semibold tracking-tight text-[#343b32]"
          >
            Koleksi Resep
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isLoading && !error && filteredRecipes.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => scrollCarousel("left")}
                disabled={!canScrollLeft}
                aria-label="Lihat resep sebelumnya"
                className="flex size-8 items-center justify-center rounded-xl border border-[#8fa58a]/25 bg-white/70 text-[#536d50] transition-colors hover:bg-[#8fa58a]/10 disabled:pointer-events-none disabled:opacity-35"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>

              <button
                type="button"
                onClick={() => scrollCarousel("right")}
                disabled={!canScrollRight}
                aria-label="Lihat resep berikutnya"
                className="flex size-8 items-center justify-center rounded-xl border border-[#8fa58a]/25 bg-white/70 text-[#536d50] transition-colors hover:bg-[#8fa58a]/10 disabled:pointer-events-none disabled:opacity-35"
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </>
          )}

          <span className="rounded-full border border-[#8fa58a]/25 bg-[#8fa58a]/10 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#536d50]">
            {formatNumber(recipes.length)}
          </span>
        </div>
      </div>

      {/* Search */}
      <div className="relative w-full">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#7b8976]"
        />

        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Cari resep..."
          aria-label="Cari resep"
          className={[
            "min-h-11 w-full rounded-xl",
            "border border-[#8fa58a]/20",
            "bg-white/65 py-2.5 pl-10 pr-4",
            "text-sm text-[#343b32]",
            "placeholder:text-[#92998d]",
            "outline-none transition-colors",
            "focus:border-[#8fa58a]",
            "focus:ring-2 focus:ring-[#8fa58a]/15",
          ].join(" ")}
        />
      </div>

      {/* Loading */}
      {isLoading && (
        <div aria-label="Memuat resep" className="min-w-0">
          <RecipeCardSkeleton />
        </div>
      )}

      {/* Error */}
      {!isLoading && error && (
        <div
          role="alert"
          className="rounded-[20px] border border-red-200 bg-red-50/70 p-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-red-600"
            />

            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-red-800">
                Resep belum dapat dimuat
              </h3>

              <p className="mt-1 text-xs leading-relaxed text-red-700">
                {error}
              </p>

              <button
                type="button"
                onClick={handleRetry}
                className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-xl bg-[#536d50] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#435a40]"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                Coba Lagi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !error && recipes.length === 0 && (
        <div className="rounded-[20px] border border-dashed border-[#8fa58a]/30 bg-white/35 px-4 py-8 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#eedcc7]/60 text-[#536d50]">
            <Croissant aria-hidden="true" className="size-6" />
          </div>

          <h3 className="mt-3 text-sm font-semibold text-[#343b32]">
            Belum ada resep
          </h3>

          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Resep yang tersedia akan muncul di sini.
          </p>

          <button
            type="button"
            onClick={handleRetry}
            className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-xl border border-[#8fa58a]/30 bg-white/70 px-3 py-2 text-xs font-semibold text-[#536d50] transition-colors hover:bg-white"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            Muat Ulang
          </button>
        </div>
      )}

      {/* Search empty state */}
      {!isLoading &&
        !error &&
        recipes.length > 0 &&
        filteredRecipes.length === 0 && (
          <div className="rounded-[20px] border border-dashed border-[#8fa58a]/30 bg-white/35 px-4 py-7 text-center">
            <Search
              aria-hidden="true"
              className="mx-auto size-6 text-[#8fa58a]"
            />

            <h3 className="mt-3 text-sm font-semibold text-[#343b32]">
              Resep tidak ditemukan
            </h3>

            <p className="mt-1 text-xs text-muted-foreground">
              Coba kata kunci lainnya.
            </p>

            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-3 text-xs font-semibold text-[#536d50] hover:underline"
            >
              Hapus pencarian
            </button>
          </div>
        )}

      {/* Recipe carousel */}
      {!isLoading && !error && filteredRecipes.length > 0 && (
        <div className="-mx-1 min-w-0 px-1">
          <div
            ref={carouselRef}
            onScroll={updateScrollButtons}
            className={[
              "flex w-full min-w-0 gap-3",
              "overflow-x-auto overflow-y-hidden",
              "snap-x snap-mandatory overscroll-x-contain",
              "px-1 py-1 scroll-smooth",
              "[scrollbar-width:thin]",
              "[scrollbar-color:#c5d0bd_transparent]",
              "[-webkit-overflow-scrolling:touch]",
            ].join(" ")}
          >
            {filteredRecipes.map((recipe) => {
              const ingredientCount =
                recipe.recipe_ingredients?.length ?? 0;

              return (
                <button
                  key={recipe.id}
                  data-recipe-card
                  type="button"
                  onClick={() => handleSelectRecipe(recipe)}
                  aria-label={`Lihat detail resep ${recipe.name}`}
                  className={[
                    "group flex w-full min-w-full shrink-0 snap-start",
                    "flex-col rounded-[22px]",
                    "border border-white/70 bg-white/55 p-4 text-left",
                    "shadow-[0_5px_20px_rgba(52,59,50,0.035)]",
                    "transition-all duration-200",
                    "hover:-translate-y-0.5",
                    "hover:border-[#8fa58a]/40",
                    "hover:bg-white/85",
                    "hover:shadow-[0_10px_28px_rgba(52,59,50,0.08)]",
                    "focus-visible:outline-2",
                    "focus-visible:outline-offset-2",
                    "focus-visible:outline-[#536d50]",
                  ].join(" ")}
                >
                  {/* Card header */}
                  <div className="flex w-full items-start justify-between gap-3">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#eedcc7]/65 text-[#536d50] transition-colors group-hover:bg-[#eedcc7]">
                      <Package aria-hidden="true" className="size-5" />
                    </div>

                    <span className="rounded-full border border-[#8fa58a]/20 bg-[#8fa58a]/10 px-2.5 py-1 text-[11px] font-semibold capitalize text-[#536d50]">
                      {recipe.source_type === "template"
                        ? "Template"
                        : "Custom"}
                    </span>
                  </div>

                  {/* Recipe information */}
                  <div className="mt-3 w-full min-w-0">
                    <h3 className="break-words text-base font-semibold text-[#343b32] transition-colors group-hover:text-[#536d50] [overflow-wrap:anywhere]">
                      {recipe.name}
                    </h3>

                    <p className="mt-0.5 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {recipe.product?.name ?? "Produk tidak tersedia"}
                    </p>

                    {recipe.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#788174]">
                        {recipe.description}
                      </p>
                    )}
                  </div>

                  {/* Recipe statistics */}
                  <div className="mt-4 grid w-full grid-cols-2 gap-2">
                    <div className="min-w-0 rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#788174]">
                        <Utensils
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        Bahan
                      </div>

                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#343b32]">
                        {formatNumber(ingredientCount)}{" "}
                        <span className="font-normal text-muted-foreground">
                          item
                        </span>
                      </p>
                    </div>

                    <div className="min-w-0 rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#788174]">
                        <Clock3
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        Hasil
                      </div>

                      <p className="mt-0.5 break-words text-sm font-semibold tabular-nums text-[#343b32]">
                        {formatNumber(recipe.yield_quantity)}{" "}
                        <span className="font-normal text-muted-foreground">
                          {recipe.yield_unit}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex w-full items-center justify-end gap-1 text-xs font-semibold text-[#536d50]">
                    <span>Buka di Studio</span>
                    <span
                      aria-hidden="true"
                      className="transition-transform group-hover:translate-x-1"
                    >
                      →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer */}
      {!isLoading && !error && recipes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#8fa58a]/15 pt-4">
          <p className="text-xs text-muted-foreground">
            {formatNumber(filteredRecipes.length)} dari{" "}
            {formatNumber(recipes.length)} resep
          </p>

          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-xs font-semibold text-[#536d50] hover:underline"
            >
              Reset pencarian
            </button>
          )}
        </div>
      )}
    </section>
  );
}
