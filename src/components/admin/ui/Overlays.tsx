"use client";

import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, AlertTriangle, Info, X } from "lucide-react";

const emptySubscribe = () => () => {};

function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

const escapeStack: Array<{ id: string; handler: () => void }> = [];
let activeBodyScrollLocks = 0;
let savedBodyOverflowValue = "";

function useEscapeKey(active: boolean, onEscape: () => void) {
  const stackId = useId();
  const onEscapeRef = useRef(onEscape);
  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!active) return;
    const entry = {
      id: stackId,
      handler: () => onEscapeRef.current(),
    };
    escapeStack.push(entry);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const top = escapeStack[escapeStack.length - 1];
      if (!top || top.id !== stackId) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      top.handler();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const idx = escapeStack.findIndex((item) => item.id === stackId);
      if (idx >= 0) escapeStack.splice(idx, 1);
    };
  }, [active, stackId]);
}

function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    if (activeBodyScrollLocks === 0) {
      savedBodyOverflowValue = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    activeBodyScrollLocks += 1;
    return () => {
      activeBodyScrollLocks = Math.max(0, activeBodyScrollLocks - 1);
      if (activeBodyScrollLocks === 0) {
        document.body.style.overflow = savedBodyOverflowValue;
        savedBodyOverflowValue = "";
      }
    };
  }, [active]);
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidthClass?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  footer?: React.ReactNode;
  zIndexClass?: string;
  className?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "max-w-xl",
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  footer,
  zIndexClass = "z-[120]",
  className = "",
  children,
}: ModalProps) {
  const mounted = useMounted();
  const titleId = useId();

  useEscapeKey(open && closeOnEscape, onClose);
  useBodyScrollLock(open);

  if (!open || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/70 p-3 sm:p-6`}
      onClick={() => {
        if (closeOnBackdrop) onClose();
      }}
    >
      <div
        className={`flex w-full ${maxWidthClass} max-h-[92vh] flex-col overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-card text-card-foreground shadow-[var(--shadow-popover)] ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || showCloseButton) && (
          <div className="flex items-start justify-between gap-3 border-b border-border bg-[var(--surface-subtle)] px-5 py-4 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2
                  id={titleId}
                  className="text-base sm:text-lg font-extrabold tracking-tight text-foreground"
                >
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto admin-scrollbar p-5">
          {children}
        </div>

        {footer && (
          <div className="border-t border-border bg-[var(--surface-subtle)] px-5 py-3.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// ConfirmDialog
// ---------------------------------------------------------------------------

export interface ConfirmDialogProps {
  open?: boolean;
  title: string;
  message?: React.ReactNode;
  description?: React.ReactNode;
  variant?: "danger" | "warning" | "info";
  destructive?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  busy?: boolean;
  closeOnBackdrop?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open = true,
  title,
  message,
  description,
  variant,
  destructive = false,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  loading = false,
  busy = false,
  closeOnBackdrop,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const mounted = useMounted();
  const titleId = useId();
  const isBusy = loading || busy;
  const resolvedVariant: "danger" | "warning" | "info" =
    variant ?? (destructive ? "danger" : "info");
  const allowBackdropClose =
    closeOnBackdrop ?? resolvedVariant !== "danger";

  useEscapeKey(open && !isBusy, onCancel);
  useBodyScrollLock(open);

  if (!open || !mounted || typeof document === "undefined") return null;

  const iconBoxClass =
    resolvedVariant === "danger"
      ? "bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25"
      : resolvedVariant === "warning"
        ? "bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25"
        : "bg-primary/12 text-primary border border-primary/25";

  const confirmBtnClass =
    resolvedVariant === "danger"
      ? "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-xs"
      : resolvedVariant === "warning"
        ? "bg-amber-700 text-white hover:bg-amber-800 shadow-xs"
        : "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)] shadow-xs";

  const Icon =
    resolvedVariant === "danger"
      ? AlertCircle
      : resolvedVariant === "warning"
        ? AlertTriangle
        : Info;

  const bodyCopy = message ?? description;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 sm:p-6"
      onClick={() => {
        if (allowBackdropClose && !isBusy) onCancel();
      }}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-popover text-popover-foreground shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 text-center">
          <div
            className={`mx-auto flex size-12 items-center justify-center rounded-full ${iconBoxClass}`}
          >
            <Icon className="size-6" />
          </div>
          <h2 id={titleId} className="mt-4 text-lg font-extrabold text-foreground">
            {title}
          </h2>
          {bodyCopy && (
            <div className="mt-2 text-sm text-muted-foreground leading-relaxed">
              {bodyCopy}
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={isBusy}
              className="flex-1 rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-50 cursor-pointer"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isBusy}
              className={`flex-1 rounded-full px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 cursor-pointer ${confirmBtnClass}`}
            >
              {isBusy ? "Working…" : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// PromptDialog (Replaces window.prompt)
// ---------------------------------------------------------------------------

export interface PromptDialogProps {
  open?: boolean;
  title: string;
  message?: React.ReactNode;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  initialValue?: string;
  inputType?: "text" | "number" | "email" | "tel" | "url";
  required?: boolean;
  minLength?: number;
  validate?: (value: string) => string | null | undefined;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: (value: string) => void | Promise<void>;
  onCancel: () => void;
}

function PromptDialogInner({
  title,
  message,
  label,
  placeholder,
  seedValue,
  inputType = "text",
  required = true,
  minLength,
  validate,
  confirmLabel = "Submit",
  cancelLabel = "Cancel",
  loading = false,
  onConfirm,
  onCancel,
}: Omit<PromptDialogProps, "open" | "defaultValue" | "initialValue"> & {
  seedValue: string;
}) {
  const titleId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [value, setValue] = useState(seedValue);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => clearTimeout(t);
  }, []);

  useEscapeKey(!loading, onCancel);
  useBodyScrollLock(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (required && !trimmed) {
      setError("Please enter a value.");
      return;
    }
    if (minLength && trimmed.length < minLength) {
      setError(`Must be at least ${minLength} characters.`);
      return;
    }
    if (validate) {
      const msg = validate(trimmed);
      if (msg) {
        setError(msg);
        return;
      }
    }
    setError(null);
    onConfirm(trimmed);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 sm:p-6"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-popover text-popover-foreground shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-extrabold text-foreground">
              {title}
            </h2>
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              aria-label="Close prompt"
              className="rounded-xl p-1 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          {message && (
            <div className="mt-2 text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {message}
            </div>
          )}

          <div className="mt-4">
            {label && (
              <label
                htmlFor={inputId}
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                {label}
              </label>
            )}
            <input
              ref={inputRef}
              id={inputId}
              type={inputType}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={placeholder}
              disabled={loading}
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm font-medium text-foreground placeholder:text-muted-foreground focus:bg-card focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
            {error && (
              <p className="mt-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}
          </div>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="flex-1 rounded-full border border-border bg-[var(--surface-subtle)] px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-[var(--surface-hover)] transition disabled:opacity-50 cursor-pointer"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] transition disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {loading ? "Saving…" : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export function PromptDialog({
  open = true,
  defaultValue,
  initialValue,
  ...rest
}: PromptDialogProps) {
  const mounted = useMounted();
  const seedValue = initialValue ?? defaultValue ?? "";
  if (!open || !mounted || typeof document === "undefined") return null;
  return <PromptDialogInner key={seedValue} seedValue={seedValue} {...rest} />;
}

// ---------------------------------------------------------------------------
// SlideDrawer
// ---------------------------------------------------------------------------

export interface SlideDrawerProps {
  open: boolean;
  onClose: () => void;
  side?: "left" | "right";
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  widthClass?: string;
  footer?: React.ReactNode;
  closeOnBackdrop?: boolean;
  zIndexClass?: string;
  children: React.ReactNode;
}

export function SlideDrawer({
  open,
  onClose,
  side = "right",
  title,
  subtitle,
  widthClass = "w-full max-w-lg",
  footer,
  closeOnBackdrop = true,
  zIndexClass = "z-[110]",
  children,
}: SlideDrawerProps) {
  const mounted = useMounted();
  const titleId = useId();

  useEscapeKey(open, onClose);
  useBodyScrollLock(open);

  if (!open || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      className={`fixed inset-0 ${zIndexClass} flex ${
        side === "left" ? "justify-start" : "justify-end"
      } bg-black/70`}
      onClick={() => {
        if (closeOnBackdrop) onClose();
      }}
    >
      <div
        className={`flex h-full ${widthClass} flex-col bg-card text-card-foreground shadow-[var(--shadow-popover)] ${
          side === "left" ? "border-r border-[var(--border-strong)]" : "border-l border-[var(--border-strong)]"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border bg-[var(--surface-subtle)] px-5 py-4 shrink-0">
          <div className="min-w-0">
            {title && (
              <h2
                id={titleId}
                className="text-base sm:text-lg font-extrabold tracking-tight text-foreground"
              >
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto admin-scrollbar p-5">
          {children}
        </div>

        {footer && (
          <div className="border-t border-border bg-[var(--surface-subtle)] px-5 py-4 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
