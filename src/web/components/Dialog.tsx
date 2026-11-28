// Confirmation dialogs in the toolkit's own style, instead of the browser's confirm().
//
//   const confirm = useConfirm();
//   if (!(await confirm({ title: "Remove …?", body: "…", confirmLabel: "Remove", tone: "danger" }))) return;

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Info, TriangleAlert } from "lucide-react";
import { Button, cx } from "./ui";

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" for things that delete or cancel (the safe button gets the focus); "info" for notices. */
  tone?: "danger" | "default" | "info";
  /** Only one button (a notice). Closing it in any way counts as the answer. */
  hideCancel?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) => new Promise<boolean>((resolve) => setOpen({ options, resolve })),
    [],
  );

  const close = (ok: boolean) => {
    open?.resolve(ok);
    setOpen(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {open && <ConfirmDialog options={open.options} onClose={close} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose: (ok: boolean) => void }) {
  const { title, body, confirmLabel, cancelLabel = "Cancel", tone = "default", hideCancel = false } = options;
  const danger = tone === "danger";
  const titleId = useId();
  const bodyId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Focus the safe choice for destructive actions, so Enter never deletes by accident.
    const previous = document.activeElement as HTMLElement | null;
    (danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose(hideCancel);
      } else if (e.key === "Tab") {
        // Keep the focus inside the dialog.
        const items = [...(panel.current?.querySelectorAll<HTMLElement>("button") ?? [])];
        if (items.length === 0) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
        e.preventDefault();
        items[next]!.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-brand-900/30 animate-[fade-in_.15s_ease-out]" onClick={() => onClose(hideCancel)} />
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body ? bodyId : undefined}
        className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl ring-1 ring-stone-200 animate-fade-up"
      >
        <div className="flex gap-4">
          {danger && (
            <div className="size-10 shrink-0 rounded-full bg-red-50 text-red-600 grid place-items-center">
              <TriangleAlert className="size-5" />
            </div>
          )}
          {tone === "info" && (
            <div className="size-10 shrink-0 rounded-full bg-brand-50 text-brand-700 grid place-items-center">
              <Info className="size-5" />
            </div>
          )}
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-stone-900">{title}</h2>
            {body && (
              <div id={bodyId} className="mt-2 text-sm text-stone-600 leading-relaxed">{body}</div>
            )}
          </div>
        </div>
        <div className={cx("mt-6 flex justify-end gap-2")}>
          {!hideCancel && <Button ref={cancelRef} variant="secondary" onClick={() => onClose(false)}>{cancelLabel}</Button>}
          <Button ref={confirmRef} variant={danger ? "danger" : "primary"} onClick={() => onClose(true)}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
