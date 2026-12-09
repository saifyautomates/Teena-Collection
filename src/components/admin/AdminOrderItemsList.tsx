"use client";

import React, { useMemo, useState } from "react";
import { Archive, ChevronDown, ChevronUp, Info, Layers, Package, Tag } from "lucide-react";
import type { Order, OrderItem, POSSale, Product } from "@/lib/types";
import { calculateProRataLineBreakdowns, formatINR, round2 } from "@/lib/pricing";

function getItemInitials(name: string): string {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
  }
  return (words[0] || "TC").slice(0, 2).toUpperCase();
}

function OrderItemThumb({
  src,
  name,
  compact = false,
}: {
  src?: string;
  name: string;
  compact?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const validSrc =
    src && !src.startsWith("data:image/svg+xml") && failedSrc !== src ? src : "";

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={name}
        className="size-full object-cover"
        onError={() => setFailedSrc(validSrc)}
      />
    );
  }

  return (
    <div className="size-full flex items-center justify-center bg-gradient-to-br from-primary/12 to-amber-500/10 text-primary">
      {compact ? (
        <span className="font-serif text-[10px] font-bold leading-none">
          {getItemInitials(name)}
        </span>
      ) : (
        <Package className="size-5 opacity-75" />
      )}
    </div>
  );
}

export interface AdminOrderItemsListProps {
  order?: Order | null;
  posSale?: POSSale | null;
  items?: OrderItem[];
  products?: Product[];
  defaultExpanded?: boolean;
  compact?: boolean;
}

export function AdminOrderItemsList({
  order,
  posSale,
  items: directItems,
  products = [],
  defaultExpanded = false,
  compact = false,
}: AdminOrderItemsListProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  const items: OrderItem[] = useMemo(() => {
    if (directItems && directItems.length > 0) return directItems;
    if (order?.items && order.items.length > 0) return order.items;
    if (posSale?.items && posSale.items.length > 0) return posSale.items;
    return [];
  }, [directItems, order, posSale]);

  const totalQuantity = useMemo(
    () => items.reduce((acc, it) => acc + Math.max(0, Number(it.quantity || 0)), 0),
    [items],
  );

  const subtotal = Number(
    order?.subtotal ??
      posSale?.subtotal ??
      items.reduce((acc, it) => acc + round2(it.unitPrice * it.quantity), 0),
  );
  const discountAmount = Number(order?.discountAmount ?? posSale?.discountAmount ?? 0);
  const couponCode = order?.couponCode || posSale?.couponCode;
  const shippingFee = Number(order?.shippingFee ?? 0);
  const codFee = Number(order?.codFee ?? 0);
  const creditApplied = Number(posSale?.creditApplied ?? 0);
  const netGoodsTotal = Math.max(0, round2(subtotal - discountAmount));
  const proRata = useMemo(
    () => calculateProRataLineBreakdowns(items, netGoodsTotal),
    [items, netGoodsTotal],
  );
  const gstTotal = Number(order?.gstTotal ?? posSale?.gstTotal ?? proRata.gstTotal);
  const roundOff = Number(posSale?.roundOff ?? 0);
  const grandTotal = Number(
    order?.total ??
      posSale?.total ??
      Math.max(0, round2(netGoodsTotal + roundOff + shippingFee + codFee)),
  );

  if (items.length === 0) {
    return (
      <div className="mt-3 rounded-2xl border border-dashed border-border bg-[var(--surface-subtle)] p-3.5 text-xs text-muted-foreground flex items-center gap-2">
        <Info className="size-4 shrink-0 text-muted-foreground/70" />
        <span>No line items recorded for this transaction.</span>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-border bg-[var(--surface-subtle)] overflow-hidden transition-all duration-200">
      {/* Expandable Header / Compact Preview */}
      {!compact && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsExpanded((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setIsExpanded((prev) => !prev);
            }
          }}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 hover:bg-[var(--surface-hover)] transition cursor-pointer select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-8 rounded-lg bg-primary/12 text-primary flex items-center justify-center shrink-0 border border-primary/25">
              <Package className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-foreground tabular-nums">
                  Items ({items.length} {items.length === 1 ? "line" : "lines"} · {totalQuantity}{" "}
                  {totalQuantity === 1 ? "unit" : "units"})
                </span>
                {couponCode && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                    <Tag className="size-2.5" />
                    {couponCode} (-{formatINR(discountAmount)})
                  </span>
                )}
              </div>

              {!isExpanded && (
                <div className="flex items-center gap-1.5 mt-2 overflow-x-auto py-0.5">
                  {items.slice(0, 5).map((it, idx) => {
                    const catalogProduct = products.find((p) => p.id === it.productId);
                    const thumb = it.image || catalogProduct?.image;
                    return (
                      <div
                        key={`${it.sku}-${idx}`}
                        title={`${it.name} (Qty: ${it.quantity})`}
                        className="size-7 rounded-md border border-border bg-card overflow-hidden shrink-0 relative"
                      >
                        <OrderItemThumb src={thumb} name={it.name} compact />
                        {it.quantity > 1 && (
                          <span className="absolute bottom-0 right-0 bg-foreground/90 text-background text-[9px] font-bold px-1 rounded-tl tabular-nums">
                            ×{it.quantity}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {items.length > 5 && (
                    <span className="text-[10px] font-bold text-muted-foreground px-1.5 py-0.5 rounded bg-muted">
                      +{items.length - 5} more
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <span className="text-xs font-bold text-primary">
              {isExpanded ? "Hide Details" : "View Details"}
            </span>
            <div className="p-1 rounded-full bg-card border border-border text-muted-foreground">
              {isExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </div>
          </div>
        </div>
      )}

      {/* Expanded Items Table & Financial Summary */}
      {(compact || isExpanded) && (
        <div className={`${compact ? "" : "border-t border-border"} bg-card p-4 space-y-4`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="pb-2 pr-3">Item</th>
                  <th className="pb-2 px-2 text-center">Qty</th>
                  <th className="pb-2 px-2 text-right">Unit Price</th>
                  <th className="pb-2 px-2 text-right">GST</th>
                  <th className="pb-2 pl-2 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {items.map((item, idx) => {
                  const catalogProduct = products.find(
                    (p) =>
                      p.id === item.productId ||
                      (item.sku && p.sku.toLowerCase() === item.sku.toLowerCase()),
                  );
                  const catalogVariant = catalogProduct?.variants?.find(
                    (v) =>
                      (item.variantId && v.id === item.variantId) ||
                      (item.sku && v.sku.toLowerCase() === item.sku.toLowerCase()),
                  );
                  const lineTotal = round2(item.unitPrice * item.quantity);
                  const lineGstAmount = proRata.lines[idx]?.gstAmount ?? 0;
                  const thumb = item.image || catalogProduct?.image;

                  return (
                    <tr key={`${item.productId}-${item.variantId || ""}-${idx}`} className="align-top">
                      <td className="py-3 pr-3">
                        <div className="flex items-start gap-3 min-w-[200px]">
                          <div className="size-12 rounded-xl border border-border bg-[var(--surface-subtle)] overflow-hidden shrink-0">
                            <OrderItemThumb src={thumb} name={item.name} />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <p className="font-bold text-foreground leading-snug break-words">
                              {item.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center rounded-md border border-border bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                {item.sku || "CUSTOM"}
                              </span>
                              {item.size && (
                                <span className="inline-flex items-center rounded-md border border-border bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                                  Size: {item.size}
                                </span>
                              )}
                              {item.color && (
                                <span className="inline-flex items-center rounded-md border border-border bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                                  {item.color}
                                </span>
                              )}
                              {item.isCustom ? (
                                <span className="inline-flex items-center rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  Custom POS
                                </span>
                              ) : catalogVariant ? (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold border ${
                                    catalogVariant.stock > 0
                                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                      : "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25"
                                  }`}
                                >
                                  <Layers className="size-2.5" />
                                  Stock: {catalogVariant.stock}
                                </span>
                              ) : catalogProduct ? (
                                <span className="inline-flex items-center rounded-md bg-[var(--surface-subtle)] border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  Stock: {catalogProduct.stock}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                  <Archive className="size-2.5" />
                                  Archived
                                </span>
                              )}
                              {Boolean(item.returnedQty && item.returnedQty > 0) && (
                                <span className="inline-flex items-center rounded-md bg-rose-500/12 border border-rose-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                                  Returned: {item.returnedQty}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2 text-center font-bold tabular-nums">
                        <span className="inline-flex rounded-full bg-primary/12 border border-primary/20 px-2 py-0.5 text-[11px] font-bold text-primary">
                          ×{item.quantity}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                        {formatINR(item.unitPrice)}
                      </td>
                      <td className="py-3 px-2 text-right text-muted-foreground tabular-nums whitespace-nowrap">
                        <div>{item.gstRate ?? 5}%</div>
                        <div className="text-[10px]">{formatINR(lineGstAmount)}</div>
                      </td>
                      <td className="py-3 pl-2 text-right font-extrabold text-foreground tabular-nums whitespace-nowrap">
                        {formatINR(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Order Financial Summary */}
          <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Items Subtotal</span>
              <span className="font-semibold text-foreground tabular-nums">
                {formatINR(subtotal)}
              </span>
            </div>
            {discountAmount > 0 && (
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                <span className="flex items-center gap-1">
                  <Tag className="size-3" />
                  Discount {couponCode ? `(${couponCode})` : ""}
                </span>
                <span className="tabular-nums">-{formatINR(discountAmount)}</span>
              </div>
            )}
            {shippingFee > 0 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Shipping</span>
                <span className="tabular-nums">{formatINR(shippingFee)}</span>
              </div>
            )}
            {codFee > 0 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>COD Handling Fee</span>
                <span className="tabular-nums">{formatINR(codFee)}</span>
              </div>
            )}
            {creditApplied > 0 && (
              <div className="flex items-center justify-between text-primary font-semibold">
                <span>Store Credit ({posSale?.creditVoucherCode || "Voucher"})</span>
                <span className="tabular-nums">-{formatINR(creditApplied)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Included GST (CGST + SGST)</span>
              <span className="tabular-nums">{formatINR(gstTotal)}</span>
            </div>
            {Math.abs(roundOff) > 0.001 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Round Off</span>
                <span className="tabular-nums">
                  {roundOff < 0 ? `-${formatINR(Math.abs(roundOff))}` : `+${formatINR(roundOff)}`}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border/70 pt-2 text-sm font-extrabold text-foreground">
              <span>Grand Total</span>
              <span className="text-primary tabular-nums">{formatINR(grandTotal)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
