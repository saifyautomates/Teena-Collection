"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastVariant = "success" | "error" | "info" | "warning";

export interface ToastOptions {
  description?: string;
  durationMs?: number;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
  description?: string;
  durationMs: number;
}

export interface ToastApi {
  success: (message: string, options?: ToastOptions | string) => string;
  error: (message: string, options?: ToastOptions | string) => string;
  info: (message: string, options?: ToastOptions | string) => string;
  warning: (message: string, options?: ToastOptions | string) => string;
}

interface ToastContextValue {
  toast: ToastApi;
  dismiss: (id: string) => void;
  clear: () => void;
}

const DEFAULT_DURATION_MS = 3500;
const MAX_TOASTS = 5;

const ToastContext = createContext<ToastContextValue | null>(null);

function normalizeOptions(options?: ToastOptions | string): ToastOptions {
  if (!options) return {};
  if (typeof options === "string") return { description: options };
  return options;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    iconWrap: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    container:
      "border-emerald-500/35 bg-popover/95 text-popover-foreground",
    iconWrap:
      "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25",
    Icon: CheckCircle2,
  },
  error: {
    container:
      "border-rose-500/35 bg-popover/95 text-popover-foreground",
    iconWrap:
      "bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25",
    Icon: AlertCircle,
  },
  warning: {
    container:
      "border-amber-500/35 bg-popover/95 text-popover-foreground",
    iconWrap:
      "bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25",
    Icon: AlertTriangle,
  },
  info: {
    container:
      "border-[var(--border-strong)] bg-popover/95 text-popover-foreground",
    iconWrap:
      "bg-primary/12 text-primary border border-primary/25",
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const seqRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clear = useCallback(() => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
    setItems([]);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const pushToast = useCallback(
    (variant: ToastVariant, message: string, options?: ToastOptions | string): string => {
      const normalized = normalizeOptions(options);
      const durationMs =
        typeof normalized.durationMs === "number"
          ? Math.max(800, normalized.durationMs)
          : DEFAULT_DURATION_MS;
      seqRef.current += 1;
      const id = `toast-${Date.now()}-${seqRef.current}`;

      const entry: ToastItem = {
        id,
        variant,
        message,
        description: normalized.description,
        durationMs,
      };

      setItems((prev) => [...prev.slice(-(MAX_TOASTS - 1)), entry]);

      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);

      return id;
    },
    [],
  );

  const toast = useMemo<ToastApi>(
    () => ({
      success: (msg, opts) => pushToast("success", msg, opts),
      error: (msg, opts) => pushToast("error", msg, opts),
      info: (msg, opts) => pushToast("info", msg, opts),
      warning: (msg, opts) => pushToast("warning", msg, opts),
    }),
    [pushToast],
  );

  const value = useMemo<ToastContextValue>(
    () => ({ toast, dismiss, clear }),
    [toast, dismiss, clear],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-4 right-4 z-[300] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
      >
        {items.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          const Icon = style.Icon;
          return (
            <div
              key={item.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-[var(--shadow-popover)] backdrop-blur-md transition-all duration-200 ${style.container}`}
            >
              <div
                className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl ${style.iconWrap}`}
              >
                <Icon className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold leading-snug text-foreground break-words">
                  {item.message}
                </p>
                {item.description && (
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground break-words">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider.");
  }
  return ctx;
}
