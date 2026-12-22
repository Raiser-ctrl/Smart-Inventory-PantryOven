export const PO_ANALYTICS_PERIOD_COOKIE = "po_analytics_period";
export const PO_TX_PERIOD_COOKIE = "po_tx_period";
export const PO_INVENTORY_PREFS_COOKIE = "po_inventory_prefs";
export const PO_BREADY_POS_COOKIE = "po_bready_pos";
export const PO_SIDEBAR_PINNED_COOKIE = "po_sidebar_pinned";

export type InventoryStatusPref = "active" | "archived" | "all";
export type InventoryCategoryPref = "all" | "raw_material" | "finished_product";

export type InventoryPrefs = {
  status?: InventoryStatusPref;
  category?: InventoryCategoryPref;
};

export type BreadyPositionPref = {
  x: number;
  y: number;
};

export function parseAnalyticsPeriodCookie(value?: string | null): 7 | 30 | null {
  if (value === "7") return 7;
  if (value === "30") return 30;
  return null;
}

export function parseTxPeriodCookie(
  value?: string | null
): "today" | "7days" | "30days" | "this_month" | "last_month" | "all" | null {
  if (
    value === "today" ||
    value === "7days" ||
    value === "30days" ||
    value === "this_month" ||
    value === "last_month" ||
    value === "all"
  ) {
    return value;
  }
  return null;
}

export function parseInventoryPrefsCookie(
  value?: string | null
): InventoryPrefs {
  if (!value) return {};
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as Record<
      string,
      unknown
    >;
    const result: InventoryPrefs = {};
    if (
      parsed.status === "active" ||
      parsed.status === "archived" ||
      parsed.status === "all"
    ) {
      result.status = parsed.status;
    }
    if (
      parsed.category === "all" ||
      parsed.category === "raw_material" ||
      parsed.category === "finished_product"
    ) {
      result.category = parsed.category;
    }
    return result;
  } catch {
    return {};
  }
}

export function parseBreadyPosCookie(
  value?: string | null
): BreadyPositionPref | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as Record<
      string,
      unknown
    >;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y) &&
      parsed.x >= 0 &&
      parsed.y >= 0
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

export function getClientCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

export function setClientCookie(
  name: string,
  value: string,
  maxAgeDays = 180
): void {
  if (typeof document === "undefined") return;
  const maxAgeSeconds = Math.max(0, Math.floor(maxAgeDays * 86400));
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${name}=${encodeURIComponent(
    value
  )}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}
