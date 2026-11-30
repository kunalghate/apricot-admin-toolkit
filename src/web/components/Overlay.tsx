// Windows over the page: a side panel (details next to the work) and a modal (a choice to make).
// Both are rendered into <body>, because the page's fade-in animation would otherwise hold a fixed
// element inside the page. Escape and a click outside close them, unless `locked`.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button, cx } from "./ui";

interface OverlayProps {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  /** While true (for example during a save), the window stays open. */
  locked?: boolean;
  /** Under the header, above the scrolling body: tabs, filters, paging. */
  toolbar?: ReactNode;
  /** Pinned at the bottom: the window's buttons. */
  footer?: ReactNode;
  /** Header buttons, left of Close. */
  actions?: ReactNode;
  children: ReactNode;
  /** CSS width, like "56rem". */
  width?: string;
  label?: string;
  /** Set when the body handles its own scrolling. */
  bodyClassName?: string;
}

function useOverlayKeys(onClose: () => void, locked?: boolean) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !lockedRef.current && onClose();
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return closeRef;
}

function Header({ title, subtitle, actions, onClose, locked, closeRef }: Pick<OverlayProps, "title" | "subtitle" | "actions" | "onClose" | "locked"> & { closeRef: React.Ref<HTMLButtonElement> }) {
  return (
    <div className="px-6 pt-5 pb-4 border-b border-stone-100 flex items-start justify-between gap-4 shrink-0">
      <div className="min-w-0">
        <div className="font-semibold text-stone-900">{title}</div>
        {subtitle && <div className="text-xs text-stone-500 mt-1">{subtitle}</div>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {actions}
        <Button ref={closeRef} variant="ghost" size="sm" icon={<X className="size-4" />} onClick={onClose} disabled={locked}>Close</Button>
      </div>
    </div>
  );
}

export function SidePanel({ title, subtitle, onClose, locked, toolbar, footer, actions, children, width = "32rem", label, bodyClassName }: OverlayProps) {
  const closeRef = useOverlayKeys(onClose, locked);
  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={label ?? (typeof title === "string" ? title : undefined)}>
      <div className="absolute inset-0 bg-stone-900/20 animate-fade-in" onClick={() => !locked && onClose()} />
      <div className="absolute right-0 top-0 h-full bg-white shadow-2xl flex flex-col animate-slide-in" style={{ width: `min(${width}, 100%)` }}>
        <Header title={title} subtitle={subtitle} actions={actions} onClose={onClose} locked={locked} closeRef={closeRef} />
        {toolbar && <div className="px-6 py-3 border-b border-stone-100 shrink-0">{toolbar}</div>}
        <div className={cx("flex-1 min-h-0", bodyClassName ?? "overflow-y-auto p-6")}>{children}</div>
        {footer && <div className="px-6 py-4 border-t border-stone-100 shrink-0">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Modal({ title, subtitle, onClose, locked, toolbar, footer, actions, children, width = "56rem", label, bodyClassName }: OverlayProps) {
  const closeRef = useOverlayKeys(onClose, locked);
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center p-6" role="dialog" aria-modal="true" aria-label={label ?? (typeof title === "string" ? title : undefined)}>
      <div className="absolute inset-0 bg-stone-900/30 animate-fade-in" onClick={() => !locked && onClose()} />
      <div className="relative max-h-[calc(100vh-3rem)] rounded-2xl bg-white shadow-2xl flex flex-col animate-fade-up" style={{ width: `min(${width}, 100%)` }}>
        <Header title={title} subtitle={subtitle} actions={actions} onClose={onClose} locked={locked} closeRef={closeRef} />
        {toolbar && <div className="px-6 py-3 border-b border-stone-100 shrink-0">{toolbar}</div>}
        <div className={cx("min-h-0", bodyClassName ?? "overflow-y-auto p-6")}>{children}</div>
        {footer && <div className="px-6 py-4 border-t border-stone-100 shrink-0">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
