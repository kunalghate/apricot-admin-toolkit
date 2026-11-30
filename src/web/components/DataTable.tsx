// One table for every list in the toolkit: sorting, search, filters, row counts and pages, on
// TanStack Table (MIT).
// Two modes: the page sorts and filters the rows it has ("local"), or the server does, a page at a
// time, for lists that can hold a million rows ("server").
import { useEffect, useMemo, useState } from "react";
import {
  columnFilteringFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnFiltersState,
  type PaginationState,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from "lucide-react";
import { Button, cx, Input, Spinner } from "./ui";
import { Combobox } from "./Combobox";

export interface Column<T> {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  /** For sorting in local mode. Leave out to make the column unsortable. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Server mode: the column can be sorted by the server. */
  sortable?: boolean;
  /** A filter dropdown above the table for this column. */
  filter?: { label: string; options: { value: string; label: string }[]; value?: (row: T) => string };
  width?: string;
  align?: "left" | "right";
  /** Keep the cell on one line (cut with …). */
  nowrap?: boolean;
  className?: string;
}

export interface TableQuery {
  offset: number;
  limit: number;
  sort?: string;
  dir: "asc" | "desc";
  q: string;
  filters: Record<string, string>;
}

type Props<T> = {
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  /** Text for the search box to look in (local mode). */
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  /** Show the search box. By default: server mode, or local mode with searchText. */
  searchable?: boolean;
  empty?: React.ReactNode;
  pageSize?: number;
  initialSort?: { id: string; dir: "asc" | "desc" };
  initialFilters?: Record<string, string>;
  toolbar?: React.ReactNode;
  onRowClick?: (row: T) => void;
  /** Server mode: change it to ask for the current page again (for example while a job runs). */
  refreshKey?: string | number;
  /** Number each row (local mode): starting value, e.g. 2 for a spreadsheet whose header is row 1. */
  rowNumbers?: { header: string; start: number };
  maxHeight?: string;
  className?: string;
} & (
  | { mode?: "local"; rows: T[] }
  | { mode: "server"; rows: T[] | null; total: number; onQuery: (q: TableQuery) => void; loading?: boolean }
);

// TanStack Table (v9) owns the row models and state: filtering, search, sorting and pages. This
// component owns the markup and look. Registered once, at module scope, as v9 asks.
const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

/** Compares two sort values: numbers as numbers, text naturally ("Row 2" before "Row 10"), empty last. */
function compare(x: unknown, y: unknown) {
  if (x == null || x === "") return y == null || y === "" ? 0 : 1;
  if (y == null || y === "") return -1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
}

export function DataTable<T>(props: Props<T>) {
  const { columns, rowKey, searchText, empty, pageSize = 50, initialSort, toolbar, onRowClick, rowNumbers, maxHeight, className } = props;
  const server = props.mode === "server";
  const searchable = props.searchable ?? (server || !!searchText);
  const [sorting, setSorting] = useState<SortingState>(initialSort ? [{ id: initialSort.id, desc: initialSort.dir === "desc" }] : []);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(
    Object.entries(props.initialFilters ?? {}).filter(([, v]) => v).map(([id, value]) => ({ id, value })),
  );
  const [globalFilter, setGlobalFilter] = useState("");
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });

  const defs = useMemo(
    () =>
      columns.map((c, i) => ({
        id: c.id,
        accessorFn: (row: T) => c.sortValue?.(row) ?? null,
        enableSorting: server ? !!c.sortable : !!c.sortValue,
        sortFn: (a: { original: T }, b: { original: T }) => compare(c.sortValue?.(a.original), c.sortValue?.(b.original)),
        sortUndefined: "last" as const,
        filterFn: (row: { original: T }, _id: string, value: unknown) => !value || c.filter?.value?.(row.original) === value,
        // The search runs once per row, on the first column, through searchText.
        enableGlobalFilter: i === 0,
      })),
    [columns, server],
  ) as never;
  const data = (server ? (props as { rows: T[] | null }).rows ?? noRows : (props as { rows: T[] }).rows) as T[];

  const table = useTable({
    features,
    columns: defs,
    data,
    getRowId: (row: T) => String(rowKey(row)),
    state: { sorting, columnFilters, globalFilter, pagination },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    globalFilterFn: ((row: { original: T }, _id: string, value: string) => !value || (searchText?.(row.original) ?? "").toLowerCase().includes(String(value).toLowerCase())) as never,
    autoResetPageIndex: false,
    ...(server ? { manualSorting: true, manualFiltering: true, manualPagination: true, rowCount: (props as { total: number }).total } : {}),
  } as never) as unknown as TableApi<T>;

  // Server mode: the server does every stage, so ask it for the page whenever the state changes.
  const sort = sorting[0];
  const query: TableQuery = {
    offset: pagination.pageIndex * pagination.pageSize,
    limit: pagination.pageSize,
    sort: sort?.id,
    dir: sort?.desc ? "desc" : "asc",
    q: globalFilter.trim(),
    filters: Object.fromEntries(columnFilters.map((f) => [f.id, String(f.value ?? "")])),
  };
  const queryKey = JSON.stringify(query);
  useEffect(() => {
    if (!server) return;
    const t = setTimeout(() => (props as { onQuery: (q: TableQuery) => void }).onQuery(query), globalFilter ? 250 : 0);
    return () => clearTimeout(t);
  }, [server, queryKey, props.refreshKey]);

  // Back to the first page when the search, filters or sorting change.
  useEffect(() => setPagination((p) => (p.pageIndex ? { ...p, pageIndex: 0 } : p)), [globalFilter, JSON.stringify(columnFilters), JSON.stringify(sorting)]);

  const total = server ? (props as { total: number }).total : table.getFilteredRowModel().rows.length;
  const rows = table.getRowModel().rows.map((r) => r.original);
  const page = pagination.pageIndex;
  const pages = Math.max(1, table.getPageCount());
  const loading = server && ((props as { rows: T[] | null }).rows === null || (props as { loading?: boolean }).loading);
  const q = globalFilter;
  const setQ = (v: string) => table.setGlobalFilter(v);
  const setPage = (n: number) => table.setPageIndex(n);
  const filters: Record<string, string> = query.filters;
  const setFilter = (id: string, v: string) => table.getColumn(id)?.setFilterValue(v || undefined);
  const sortOf = (id: string) => table.getColumn(id)?.getIsSorted() ?? false;
  const canSort = (id: string) => !!table.getColumn(id)?.getCanSort();
  const toggleSort = (id: string) => {
    const now = sortOf(id);
    setSorting(now === false ? [{ id, desc: false }] : now === "asc" ? [{ id, desc: true }] : []);
  };
  const filterable = columns.filter((c) => c.filter);

  return (
    <div className={cx("rounded-2xl bg-white ring-1 ring-stone-200/80 shadow-sm overflow-hidden", className)}>
      {(searchable || filterable.length > 0 || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-stone-100">
          {searchable && (
            <div className="relative w-64">
              <Search className="size-4 absolute left-3 top-2.5 text-stone-400" />
              <Input
                className="pl-9 h-9"
                placeholder={props.searchPlaceholder ?? "Search"}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          )}
          {filterable.map((c) => (
            <div key={c.id} className="w-48">
              <Combobox
                ariaLabel={c.filter!.label}
                value={filters[c.id] ?? ""}
                placeholder={c.filter!.label}
                options={[{ value: "", label: `${c.filter!.label}: all` }, ...c.filter!.options.map((o) => ({ value: o.value, label: `${c.filter!.label}: ${o.label}` }))]}
                onChange={(v) => setFilter(c.id, v)}
              />
            </div>
          ))}
          <div className="ml-auto flex items-center gap-2">{toolbar}</div>
        </div>
      )}
      <div className="overflow-auto" style={{ maxHeight }}>
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-xs text-stone-500 sticky top-0 z-10">
            <tr>
              {rowNumbers && <th className="px-3 py-2 text-right font-normal w-14 bg-stone-50">{rowNumbers.header}</th>}
              {columns.map((c) => {
                const sorted = sortOf(c.id);
                const active = sorted !== false;
                return (
                  <th
                    key={c.id}
                    style={{ width: c.width }}
                    className={cx("px-3 py-2 font-normal whitespace-nowrap bg-stone-50", c.align === "right" ? "text-right" : "text-left")}
                    aria-sort={active ? (sorted === "asc" ? "ascending" : "descending") : undefined}
                  >
                    {canSort(c.id) ? (
                      <button className={cx("inline-flex items-center gap-1 cursor-pointer hover:text-stone-900", active && "text-stone-900 font-medium")} onClick={() => toggleSort(c.id)}>
                        {c.header}
                        {active ? sorted === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cx("border-t border-stone-100 align-top", onRowClick && "cursor-pointer hover:bg-stone-50")}
              >
                {rowNumbers && <td className="px-3 py-2 text-right text-xs text-stone-400 tabular-nums">{rowNumbers.start + page * pageSize + i}</td>}
                {columns.map((c) => (
                  <td key={c.id} className={cx("px-3 py-2", c.align === "right" && "text-right tabular-nums", c.nowrap && "whitespace-nowrap max-w-72 truncate", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {loading && rows.length === 0 && <div className="p-6"><Spinner /></div>}
        {!loading && rows.length === 0 && <div className="p-8 text-center text-sm text-stone-500">{empty ?? "Nothing to show."}</div>}
      </div>
      {total > 0 && (
        <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-stone-100 text-xs text-stone-500">
          <span className="tabular-nums">
            {(page * pageSize + 1).toLocaleString()} to {Math.min(total, (page + 1) * pageSize).toLocaleString()} of {total.toLocaleString()}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)} icon={<ChevronLeft className="size-4" />}>Previous</Button>
              <span className="tabular-nums px-1">Page {page + 1} of {pages.toLocaleString()}</span>
              <Button size="sm" variant="ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const noRows: never[] = [];

/** The part of the TanStack table API this component uses. */
interface TableApi<T> {
  getRowModel: () => { rows: { original: T }[] };
  getFilteredRowModel: () => { rows: unknown[] };
  getPageCount: () => number;
  setGlobalFilter: (v: string) => void;
  setPageIndex: (n: number) => void;
  getColumn: (id: string) => { setFilterValue: (v: unknown) => void; getIsSorted: () => false | "asc" | "desc"; getCanSort: () => boolean } | undefined;
}
