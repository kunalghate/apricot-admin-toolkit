// A dropdown with a search box, for long lists like a spreadsheet's columns.
// Keyboard: arrows move, Enter picks, Esc closes. The list opens over the page (portal), so a table or
// card around it can't cut it off.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cx } from "./ui";

export interface ComboOption {
  value: string;
  label: string;
  /** Shown under a line at the end of the list, e.g. "Same value for every row". */
  extra?: boolean;
  /** Shown, but can't be picked. */
  disabled?: boolean;
}

export function Combobox({
  value,
  options,
  onChange,
  placeholder,
  size = "md",
  className,
  ariaLabel,
  searchable,
  noun = "column",
}: {
  value: string;
  options: ComboOption[];
  onChange: (value: string) => void;
  placeholder: string;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
  /** Show the search box. By default only for lists longer than 7. */
  searchable?: boolean;
  /** What the list holds, for the search box: "Find a column", "No column has …". */
  noun?: string;
}) {
  const withSearch = searchable ?? options.length > 7;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q));
  const current = options.find((o) => o.value === value);

  const place = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setPos({ left: r.left, top: below < 300 && r.top > below ? r.top : r.bottom + 4, width: Math.max(r.width, 240), up: below < 300 && r.top > below });
  };
  useLayoutEffect(() => {
    if (!open) return;
    place();
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setTimeout(() => (withSearch ? input.current : list.current)?.focus(), 0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    // The page scrolled: follow the button, and close once it's out of sight.
    const move = (e: Event) => {
      // A scroll of the whole page comes from window or document, which the list never contains.
      if (e.target instanceof Node && list.current?.contains(e.target)) return;
      const r = button.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) setOpen(false);
      else place();
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [open]);
  useEffect(() => {
    // Scroll only the list, never the page behind it.
    const box = list.current?.querySelector<HTMLElement>("[data-scroll]");
    const row = box?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (box && row) {
      if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
      else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    }
  }, [active, open]);

  const pick = (o: ComboOption) => {
    if (o.disabled) return;
    onChange(o.value);
    setOpen(false);
    button.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) pick(shown[active]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={current?.label}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cx(
          "w-full flex items-center gap-2 rounded-lg bg-white ring-1 ring-stone-200 text-left cursor-pointer",
          "focus:outline-none focus:ring-2 focus:ring-sky-400",
          size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm",
          className,
        )}
      >
        <span className={cx("flex-1 truncate", !current && "text-stone-400")}>{current?.label ?? placeholder}</span>
        <ChevronDown className="size-4 text-stone-400 shrink-0" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            tabIndex={-1}
            onKeyDown={withSearch ? undefined : onKey}
            className="fixed z-50 rounded-xl bg-white shadow-xl ring-1 ring-stone-200 overflow-hidden focus:outline-none"
            style={{ left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top + 4 } : { top: pos.top }) }}
          >
            {withSearch && <div className="p-2 border-b border-stone-100 relative">
              <Search className="size-4 absolute left-4 top-4 text-stone-400" />
              <input
                ref={input}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKey}
                placeholder={`Find a ${noun}`}
                className="w-full h-8 rounded-md bg-stone-50 pl-8 pr-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>}
            <div data-scroll className="max-h-64 overflow-y-auto py-1 relative">
              {shown.length === 0 && <div className="px-3 py-2 text-sm text-stone-500">No {noun} has "{query}" in its name.</div>}
              {shown.map((o, i) => (
                <div key={o.value}>
                  {o.extra && !shown[i - 1]?.extra && <div className="my-1 border-t border-stone-100" />}
                  <div
                    role="option"
                    aria-selected={o.value === value}
                    data-index={i}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(o);
                    }}
                    aria-disabled={o.disabled || undefined}
                    className={cx(
                      "flex items-start gap-2 px-3 py-1.5 text-sm leading-snug",
                      o.disabled ? "text-stone-400 cursor-not-allowed" : "cursor-pointer",
                      i === active && !o.disabled && "bg-brand-50",
                      o.extra && !o.disabled && "text-stone-600",
                    )}
                  >
                    <span className="flex-1 min-w-0 break-words">{o.label}</span>
                    {o.value === value && <Check className="size-4 mt-0.5 text-brand-700 shrink-0" />}
                  </div>
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
