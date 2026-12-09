"use client";

import React from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";

export interface ChunkErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string | number;
  title?: string;
  description?: string;
  onReset?: () => void;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
  retryCount: number;
}

function isChunkLoadFailure(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  const msg = error instanceof Error ? error.message : String(error || "");
  return (
    name === "ChunkLoadError" ||
    /ChunkLoadError/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
}

export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  constructor(props: ChunkErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
      isChunkError: false,
      retryCount: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ChunkErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected error occurred while loading this view.",
      isChunkError: isChunkLoadFailure(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("ChunkErrorBoundary caught error:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: ChunkErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        errorMessage: "",
        isChunkError: false,
      });
    }
  }

  private handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: "",
      isChunkError: false,
      retryCount: prev.retryCount + 1,
    }));
    this.props.onReset?.();
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const heading =
        this.props.title ||
        (this.state.isChunkError
          ? "Module failed to load"
          : "Something went wrong");

      const detail =
        this.props.description ||
        (this.state.isChunkError
          ? "A network drop or updated deployment prevented this module from loading. Retry or reload the page."
          : "An unexpected error interrupted this panel. You can retry loading it or reload the page.");

      return (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/30 bg-card p-6 sm:p-8 text-center shadow-[var(--shadow-card)] my-2"
        >
          <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="size-5" />
          </div>
          <h3 className="text-base font-bold text-foreground">{heading}</h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-muted-foreground leading-relaxed">
            {detail}
          </p>
          {this.state.errorMessage && (
            <p className="mx-auto mt-2 max-w-lg truncate rounded-lg border border-border bg-[var(--surface-subtle)] px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
              {this.state.errorMessage}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-[var(--primary-hover)] px-4 py-2 text-xs font-bold text-primary-foreground transition cursor-pointer shadow-xs"
            >
              <RotateCcw className="size-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] px-4 py-2 text-xs font-bold text-foreground transition cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
              <span>Reload Page</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <React.Fragment key={this.state.retryCount}>
        {this.props.children}
      </React.Fragment>
    );
  }
}
