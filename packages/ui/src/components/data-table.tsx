import * as React from "react";
import { ChevronDown, Download } from "lucide-react";
import { cn } from "../lib/cn";
import { Button } from "./button";
import { SkeletonRows } from "./skeleton";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  align?: "left" | "right";
  /** Plain-text value used for CSV export (defaults to the raw field). */
  csv?: (row: T) => string | number;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  isLoading?: boolean;
  emptyMessage?: React.ReactNode;
  className?: string;
  /** Shows an "Export CSV" button; the value is the downloaded file's base name. */
  exportFileName?: string;
  /** Phones: a column shown on the right of each card's title line (e.g. the row's total). */
  phoneSummaryKey?: string;
  /** Phones: only these columns show in each card; the others fold under "More". Default: all. */
  phoneKeys?: string[];
  /** Phones: the column used as each card's title. Default: the first column. */
  phoneTitleKey?: string;
}

function cellText<T>(column: DataTableColumn<T>, row: T): string | number {
  if (column.csv) return column.csv(row);
  const value = (row as Record<string, unknown>)[column.key];
  return typeof value === "number" ? value : String(value ?? "");
}

function toCsv<T>(columns: DataTableColumn<T>[], rows: T[]): string {
  const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [columns.map((c) => escape(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => escape(cellText(c, row))).join(","));
  return lines.join("\n");
}

function downloadCsv(name: string, content: string) {
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface PhoneField {
  key: string;
  header: string;
  value: React.ReactNode;
}

/**
 * One row as a phone card. When some columns are folded, a small chevron button sits at the end of
 * the title line (44px tap target, no extra row); the folded part slides open in 180ms.
 */
function PhoneCard({
  title,
  summary,
  shown,
  folded,
}: {
  title: React.ReactNode;
  summary?: { header: string; value: React.ReactNode };
  shown: PhoneField[];
  folded: PhoneField[];
}) {
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-body font-semibold text-foreground">{title}</div>
        <div className="flex shrink-0 items-center gap-1">
          {summary && (
            <div className="text-end text-body font-semibold tabular-nums text-foreground">
              <span className="sr-only">{summary.header}: </span>
              {summary.value}
            </div>
          )}
          {folded.length > 0 && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={open ? "Less" : "More"}
              onClick={() => setOpen((v) => !v)}
              className="-my-3 -me-3 inline-flex h-11 w-11 items-center justify-center rounded-lg text-primary-700 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown
                aria-hidden="true"
                className={cn("h-5 w-5 transition-transform duration-[180ms] ease-out motion-reduce:transition-none", open && "rotate-180")}
              />
            </button>
          )}
        </div>
      </div>
      {shown.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {shown.map((f) => (
            <div key={f.key} className="flex items-baseline justify-between gap-3 text-body">
              <span className="text-muted-foreground">{f.header}</span>
              <span className="text-end font-medium tabular-nums text-foreground">{f.value}</span>
            </div>
          ))}
        </div>
      )}
      {folded.length > 0 && (
        <div
          id={panelId}
          aria-hidden={!open}
          className={cn(
            "grid transition-[grid-template-rows,opacity,visibility] duration-[180ms] ease-out motion-reduce:transition-none",
            open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"
          )}
        >
          <div className="overflow-hidden">
            <div className="space-y-1.5 pt-1.5">
              {folded.map((f) => (
                <div key={f.key} className="flex items-baseline justify-between gap-3 text-body">
                  <span className="text-muted-foreground">{f.header}</span>
                  <span className="text-end font-medium tabular-nums text-foreground">{f.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Report/list table. From `sm` up it is a normal table; on phones every row
 * becomes a card (first column as the title, the rest as label/value pairs),
 * so nothing scrolls sideways.
 */
export function DataTable<T>({
  columns,
  rows,
  isLoading,
  emptyMessage = "No results found.",
  className,
  exportFileName,
  phoneSummaryKey,
  phoneKeys,
  phoneTitleKey,
}: DataTableProps<T>) {
  const first = (phoneTitleKey && columns.find((c) => c.key === phoneTitleKey)) || columns[0];
  const others = columns.filter((c) => c !== first);
  const summary = phoneSummaryKey ? others.find((c) => c.key === phoneSummaryKey) : undefined;
  const rest = others.filter((c) => c !== summary);
  const shown = phoneKeys ? rest.filter((c) => phoneKeys.includes(c.key)) : rest;
  const folded = phoneKeys ? rest.filter((c) => !phoneKeys.includes(c.key)) : [];
  const renderCell = (column: DataTableColumn<T>, row: T) =>
    column.render ? column.render(row) : String((row as Record<string, unknown>)[column.key] ?? "");

  return (
    <div className={cn("space-y-2", className)}>
      {exportFileName && rows.length > 0 && !isLoading && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => downloadCsv(exportFileName, toCsv(columns, rows))}
          >
            <Download className="me-1.5 h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {isLoading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-body text-muted-foreground">{emptyMessage}</div>
        ) : (
          <>
            {/* Phones: one card per row */}
            <ul className="divide-y divide-border sm:hidden">
              {rows.map((row, rowIndex) => (
                <PhoneCard
                  key={rowIndex}
                  title={first ? renderCell(first, row) : null}
                  summary={summary ? { header: summary.header, value: renderCell(summary, row) } : undefined}
                  shown={shown.map((column) => ({ key: column.key, header: column.header, value: renderCell(column, row) }))}
                  folded={folded.map((column) => ({ key: column.key, header: column.header, value: renderCell(column, row) }))}
                />
              ))}
            </ul>

            <div className="hidden w-full overflow-x-auto sm:block">
              <table className="w-full text-body">
                <thead className="border-b border-border bg-muted/50">
                  <tr>
                    {columns.map((column) => (
                      <th
                        key={column.key}
                        className={cn(
                          "h-10 whitespace-nowrap px-4 align-middle text-[13px] font-semibold text-muted-foreground",
                          column.align === "right" ? "text-right" : "text-left"
                        )}
                      >
                        {column.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="transition-colors hover:bg-muted/40">
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={cn(
                            "px-4 py-3.5 align-middle tabular-nums",
                            column.align === "right" ? "text-right tabular-nums" : "text-left"
                          )}
                        >
                          {renderCell(column, row)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Alias: DataTable already renders cards on phones. */
export const ResponsiveTable = DataTable;
