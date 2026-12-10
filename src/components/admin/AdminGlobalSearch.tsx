"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Package,
  Receipt,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { formatINR } from "@/lib/pricing";

export interface SearchResultItem {
  id: string;
  category: "products" | "pos" | "customers" | "navigation";
  title: string;
  subtitle: string;
  meta?: string;
  tab: string;
  subtab?: string;
  filter?: string;
  entityId?: string;
}

const QUICK_NAV_ACTIONS: SearchResultItem[] = [
  {
    id: "nav-dashboard",
    category: "navigation",
    title: "Store Dashboard",
    subtitle: "Reconciled boutique revenue, profit, stock & POS analytics",
    tab: "dashboard",
  },
  {
    id: "nav-billing",
    category: "navigation",
    title: "POS Billing Terminal",
    subtitle: "Boutique point of sale, barcode billing & held carts",
    tab: "billing",
    subtab: "pos",
  },
  {
    id: "nav-pos-returns",
    category: "navigation",
    title: "Offline POS Returns & Exchange Credits",
    subtitle: "Process in-store returns, restock items & issue TC-CR vouchers",
    tab: "billing",
    subtab: "returns",
  },
  {
    id: "nav-pos-sales",
    category: "navigation",
    title: "Offline Sales & Analytics",
    subtitle: "Hourly footfall, tender breakdown & POS invoice ledger",
    tab: "billing",
    subtab: "sales",
  },
  {
    id: "nav-labels",
    category: "navigation",
    title: "Barcode Label Studio",
    subtitle: "Print Code128 garment tags and A4 24-label sheets",
    tab: "billing",
    subtab: "labels",
  },
  {
    id: "nav-products",
    category: "navigation",
    title: "Products & Stock",
    subtitle: "Manage ethnic wear catalog, variants, GST/HSN & bulk import",
    tab: "products",
  },
  {
    id: "nav-bulk-import",
    category: "navigation",
    title: "Bulk Import Catalog (CSV / XML)",
    subtitle: "Batch upload or update products, variants & barcodes",
    tab: "products",
    filter: "bulk-import",
  },
  {
    id: "nav-categories",
    category: "navigation",
    title: "Categories",
    subtitle: "Manage boutique collections & display ordering",
    tab: "categories",
  },
  {
    id: "nav-customers",
    category: "navigation",
    title: "Customer Directory",
    subtitle: "View boutique customers, VIP spend, credits & POS history",
    tab: "customers",
  },
  {
    id: "nav-admins",
    category: "navigation",
    title: "Admin & Sessions",
    subtitle: "Manage admin accounts & active logged-in devices",
    tab: "admins",
  },
  {
    id: "nav-settings",
    category: "navigation",
    title: "Boutique Settings",
    subtitle: "Configure boutique identity, GSTIN, address, contact & store hours",
    tab: "settings",
  },
];

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export interface AdminGlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (
    tab: string,
    subtab?: string,
    filter?: string,
    entityId?: string,
  ) => void;
}

function AdminGlobalSearchModal({
  onClose,
  onNavigate,
}: Omit<AdminGlobalSearchProps, "isOpen">) {
  const { db, currentAdmin, ensureFullBootstrap, hasFullData } = useAdminStore();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 120);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!hasFullData) {
      void ensureFullBootstrap();
    }
  }, [hasFullData, ensureFullBootstrap]);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(t);
  }, []);

  const allowedQuickNavActions = useMemo(() => {
    const role = currentAdmin?.role;
    const email = (currentAdmin?.email || "").trim().toLowerCase();
    return QUICK_NAV_ACTIONS.filter((nav) => {
      if (nav.tab === "admins" && email !== "jackxparrowww@gmail.com") return false;
      if (nav.tab === "settings" && role !== "super_admin") return false;
      if (
        role === "cashier" &&
        !["billing", "sales", "products", "customers"].includes(nav.tab)
      ) {
        return false;
      }
      if (
        role === "manager" &&
        !["dashboard", "billing", "sales", "products", "categories", "customers"].includes(nav.tab)
      ) {
        return false;
      }
      return true;
    });
  }, [currentAdmin?.email, currentAdmin?.role]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return allowedQuickNavActions;

    const matched: SearchResultItem[] = [];

    // 1. Products (name / SKU / barcode / category)
    for (const p of db?.products || []) {
      const variantMatch = p.variants?.some(
        (v) =>
          v.sku.toLowerCase().includes(q) ||
          v.barcode.toLowerCase().includes(q) ||
          v.color.toLowerCase().includes(q) ||
          v.size.toLowerCase().includes(q),
      );
      if (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        variantMatch
      ) {
        matched.push({
          id: `product-${p.id}`,
          category: "products",
          title: p.name,
          subtitle: `${p.category} · SKU: ${p.sku} · Stock: ${p.stock} · Barcode: ${p.barcode}`,
          meta: formatINR(p.price),
          tab: "products",
          entityId: p.id,
        });
      }
    }

    // 2. Offline POS Sales (invoiceNumber / customer / phone)
    for (const s of db?.posSales || []) {
      if (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerPhone || "").toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      ) {
        matched.push({
          id: `pos-${s.id}`,
          category: "pos",
          title: `${s.invoiceNumber} — ${s.customerName}`,
          subtitle: `${s.paymentMethod} · ${s.customerPhone || "Walk-in"} · ${s.status.toUpperCase()}`,
          meta: formatINR(s.total),
          tab: "billing",
          subtab: "sales",
          entityId: s.id,
        });
      }
    }

    // 3. Customers (name / phone / email)
    for (const c of db?.customers || []) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      ) {
        matched.push({
          id: `customer-${c.id}`,
          category: "customers",
          title: c.name,
          subtitle: `${c.phone} · ${c.email || "No email"} · ${c.totalOrders} orders`,
          meta: formatINR(c.totalSpent),
          tab: "customers",
          entityId: c.id,
        });
      }
    }

    // 4. Quick Nav Actions (role-filtered)
    for (const nav of allowedQuickNavActions) {
      if (
        nav.title.toLowerCase().includes(q) ||
        nav.subtitle.toLowerCase().includes(q) ||
        nav.tab.toLowerCase().includes(q)
      ) {
        matched.push(nav);
      }
    }

    return matched.slice(0, 32);
  }, [allowedQuickNavActions, debouncedQuery, db]);

  const safeSelectedIndex = results.length > 0 ? Math.min(selectedIndex, results.length - 1) : 0;

  const handleSelect = (item: SearchResultItem) => {
    onNavigate(item.tab, item.subtab, item.filter, item.entityId);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[safeSelectedIndex]) {
        handleSelect(results[safeSelectedIndex]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const categoryIcons: Record<SearchResultItem["category"], typeof Package> = {
    products: Package,
    pos: Receipt,
    customers: Users,
    navigation: Sparkles,
  };

  const categoryBadges: Record<SearchResultItem["category"], string> = {
    products: "Product",
    pos: "POS",
    customers: "Customer",
    navigation: "Go to",
  };

  const categoryBadgeColors: Record<SearchResultItem["category"], string> = {
    products:
      "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25",
    pos: "bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-500/25",
    customers:
      "bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25",
    navigation:
      "bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25",
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Admin Search"
      className="fixed inset-0 z-[150] flex items-start justify-center bg-black/65 p-4 pt-14 sm:pt-24 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-popover text-popover-foreground shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="relative flex items-center border-b border-border bg-[var(--surface-subtle)] px-4 py-3.5">
          <Search className="size-5 text-primary shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search products, SKUs, barcodes, POS invoices, customers…"
            aria-label="Admin global search"
            className="ml-3 w-full bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedIndex(0);
              }}
              aria-label="Clear search query"
              className="rounded-full p-1 text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground transition cursor-pointer"
            >
              <X className="size-4" />
            </button>
          )}
          <kbd className="ml-2 hidden sm:inline-flex items-center rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto admin-scrollbar p-2">
          {results.length === 0 ? (
            <div className="py-12 text-center">
              <Search className="mx-auto size-8 text-muted-foreground/40" />
              <p className="mt-2 text-sm font-bold text-foreground">No matches found</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try a POS invoice (POS-2026-001), product name, SKU, barcode, or customer phone.
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {results.map((item, index) => {
                const Icon = categoryIcons[item.category];
                const isSelected = index === safeSelectedIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition-all cursor-pointer ${
                        isSelected
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-foreground hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                            isSelected
                              ? "bg-white/20 text-white"
                              : "bg-[var(--surface-subtle)] border border-border/70 text-muted-foreground"
                          }`}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-xs font-bold leading-tight">
                              {item.title}
                            </p>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                                isSelected
                                  ? "bg-white/20 text-white border border-white/20"
                                  : categoryBadgeColors[item.category]
                              }`}
                            >
                              {categoryBadges[item.category]}
                            </span>
                          </div>
                          <p
                            className={`truncate text-[11px] mt-0.5 ${
                              isSelected ? "text-white/85" : "text-muted-foreground"
                            }`}
                          >
                            {item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pl-3 shrink-0">
                        {item.meta && (
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              isSelected ? "text-white" : "text-foreground"
                            }`}
                          >
                            {item.meta}
                          </span>
                        )}
                        <ArrowRight
                          className={`size-3.5 transition-transform ${
                            isSelected ? "translate-x-0.5 opacity-100" : "opacity-0"
                          }`}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border bg-[var(--surface-subtle)] px-4 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-border bg-card px-1 py-0.5 font-mono text-[9px]">
                ↑
              </kbd>{" "}
              <kbd className="rounded border border-border bg-card px-1 py-0.5 font-mono text-[9px]">
                ↓
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[9px]">
                Enter
              </kbd>{" "}
              Open
            </span>
          </div>
          <span className="tabular-nums">{results.length} results</span>
        </div>
      </div>
    </div>
  );
}

export function AdminGlobalSearch({
  isOpen,
  onClose,
  onNavigate,
}: AdminGlobalSearchProps) {
  if (!isOpen) return null;
  return <AdminGlobalSearchModal onClose={onClose} onNavigate={onNavigate} />;
}
