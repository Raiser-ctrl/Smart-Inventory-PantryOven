
"use client";

import { useState } from "react";

import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type ArchiveStatus = "active" | "archived" | "all";

type ExportFormat = "csv" | "xlsx";

type Props = {
  search: string;
  type: string;
  status: ArchiveStatus;
  startDate: string;
  endDate: string;
};

const MAX_SEARCH_LENGTH = 100;

const VALID_TRANSACTION_TYPES = [
  "all",
  "stock_in",
  "stock_out",
  "usage",
  "waste",
] as const;

function isValidDate(value: string) {
  if (!value) return true;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export default function TransactionExport({
  search,
  type,
  status,
  startDate,
  endDate,
}: Props) {
  const [exporting, setExporting] =
    useState<ExportFormat | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const hasInvalidRange =
    !isValidDate(startDate) ||
    !isValidDate(endDate) ||
    Boolean(
      startDate &&
      endDate &&
      startDate > endDate
    );

  const hasInvalidType =
    !VALID_TRANSACTION_TYPES.some(
      (value) => value === type
    );

  const exportDisabled =
    hasInvalidRange ||
    hasInvalidType ||
    exporting !== null;

  function buildExportUrl(format: ExportFormat) {
    const params = new URLSearchParams();

    params.set("format", format);
    params.set("status", status);

    const normalizedSearch = search
      .trim()
      .slice(0, MAX_SEARCH_LENGTH);

    if (normalizedSearch) {
      params.set("search", normalizedSearch);
    }

    if (type !== "all") {
      params.set("type", type);
    }

    if (startDate) {
      params.set("startDate", startDate);
    }

    if (endDate) {
      params.set("endDate", endDate);
    }

    return `/api/v1/transactions/export?${params.toString()}`;
  }

  async function handleExport(format: ExportFormat) {
    if (exportDisabled) return;

    setExporting(format);
    setErrorMessage("");

    try {
      const response = await fetch(buildExportUrl(format), {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!response.ok) {
        const errorBody = (await response
          .json()
          .catch(() => null)) as { message?: string } | null;

        throw new Error(
          errorBody?.message || "Failed to export transactions."
        );
      }

      const blob = await response.blob();
      const disposition =
        response.headers.get("content-disposition") ?? "";
      const filenameMatch = disposition.match(
        /filename="([^"]+)"/i
      );
      const fallbackName = `pantryoven-stock-report.${format}`;
      const filename = filenameMatch?.[1] || fallbackName;

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to export transactions."
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={exportDisabled}
          aria-label="Export transaction history"
          title={
            hasInvalidRange
              ? "Invalid date range"
              : hasInvalidType
                ? "Invalid transaction type"
                : "Export transaction history"
          }
          className="min-h-11 w-full gap-2 sm:w-auto rounded-xl border-[#8FA58A]/25 bg-white/70 text-[#536D50] hover:bg-white hover:text-[#343B32] focus-visible:ring-[#8FA58A]/45"
        >
          {exporting ? (
            <Loader2
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin"
            />
          ) : (
            <Download
              aria-hidden="true"
              className="size-4 shrink-0"
            />
          )}

          {exporting ? "Exporting..." : "Export"}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-48 max-w-[calc(100vw-2rem)] p-1 rounded-2xl border-[#8FA58A]/20 bg-[#FCFBF7] text-[#343B32] shadow-lg"
      >
        <DropdownMenuItem
          disabled={exportDisabled}
          onSelect={() => void handleExport("csv")}
          className="min-h-11 cursor-pointer gap-2 rounded-xl px-3 focus:bg-[#8FA58A]/15 focus:text-[#343B32]"
        >
          <FileText
            aria-hidden="true"
            className="size-4 shrink-0"
          />
          Export CSV
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={exportDisabled}
          onSelect={() => void handleExport("xlsx")}
          className="min-h-11 cursor-pointer gap-2 rounded-xl px-3 focus:bg-[#8FA58A]/15 focus:text-[#343B32]"
        >
          <FileSpreadsheet
            aria-hidden="true"
            className="size-4 shrink-0"
          />
          Export Excel
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {errorMessage && (
      <p role="alert" className="text-xs text-destructive">
        {errorMessage}
      </p>
    )}
    </div>
  );
}
