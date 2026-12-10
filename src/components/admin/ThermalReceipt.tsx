"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Printer, Receipt } from "lucide-react";
import type { Order, POSSale, StoreSettings } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { encodeCode128B } from "@/lib/barcode-svg";
import { formatISTDateTime } from "@/lib/date-utils";
import {
  calculateProRataLineBreakdowns,
  extractGstinStateCode,
  formatINR,
  normalizeGstin,
  round2,
} from "@/lib/pricing";
import { buildThermalReceiptHtml, printHtmlDocument } from "@/lib/print-utils";

const FALLBACK_SETTINGS = {
  brandName: "Teena Collection",
  tagline: "Designer Suits & Handloom Sarees",
  storeAddress: "Teena Collection, Kota, Rajasthan",
  contactPhone: "+91 98765 43210",
  contactEmail: "jackxparrowww@gmail.com",
  gstin: "08AABCT1234F1Z5",
} as StoreSettings;

export interface ThermalReceiptProps {
  open: boolean;
  sale?: POSSale | null;
  order?: Order | null;
  autoPrint?: boolean;
  onPrintSuccess?: () => void;
  onPrintFail?: () => void;
  onClose: () => void;
}

export function ThermalReceipt({
  open,
  sale,
  order,
  autoPrint = false,
  onPrintSuccess,
  onPrintFail,
  onClose,
}: ThermalReceiptProps) {
  const { db } = useAdminStore();
  const { toast } = useToast();
  const [printing, setPrinting] = useState(false);
  const [printStatus, setPrintStatus] = useState<"idle" | "printing" | "success" | "failed">("idle");
  const autoPrintedKeyRef = useRef<string | null>(null);

  const settings = db?.settings || FALLBACK_SETTINGS;
  const docNumber = sale?.invoiceNumber || order?.orderNumber || "POS-000";
  const customerName = sale?.customerName || order?.customerName || "Walk-in Customer";
  const customerPhone = sale?.customerPhone || order?.customerPhone || "";
  const customerGstin = normalizeGstin(sale?.customerGstin || order?.customerGstin);
  const sellerStateCode = extractGstinStateCode(settings.gstin) || "08";
  const buyerStateCode = customerGstin ? extractGstinStateCode(customerGstin) : undefined;
  const isInterState = Boolean(buyerStateCode && buyerStateCode !== sellerStateCode);
  const createdAt = sale?.createdAt || order?.createdAt || "";
  const items = useMemo(() => sale?.items || order?.items || [], [sale, order]);
  const subtotal = sale?.subtotal ?? order?.subtotal ?? 0;
  const discountAmount = sale?.discountAmount ?? order?.discountAmount ?? 0;
  const creditApplied = sale?.creditApplied ?? 0;
  const roundOff = sale?.roundOff ?? 0;
  const total = sale?.total ?? order?.total ?? 0;

  const proRata = useMemo(() => {
    const netGoodsTotal = sale
      ? round2(Math.max(0, total - roundOff))
      : Math.max(0, round2(subtotal - discountAmount));
    return calculateProRataLineBreakdowns(
      items.map((item) => ({
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        gstRate: item.gstRate,
      })),
      netGoodsTotal,
    );
  }, [items, sale, total, roundOff, subtotal, discountAmount]);

  const taxableSubtotal = sale?.taxableSubtotal ?? proRata.taxableSubtotal;
  const gstTotal = sale?.gstTotal ?? order?.gstTotal ?? proRata.gstTotal;
  const moneyCollected =
    sale?.moneyCollected ?? (order?.paymentStatus === "paid" ? order.total : 0);
  const paymentMethod = sale?.paymentMethod || order?.paymentMethod || "Cash";

  const encodedBarcode = useMemo(() => encodeCode128B(docNumber), [docNumber]);

  const handlePrint = useCallback(async () => {
    setPrinting(true);
    setPrintStatus("printing");
    try {
      const html = buildThermalReceiptHtml({ sale, order, settings });
      const ok = await printHtmlDocument(html, {
        pageSize: "thermal-80",
        title: `Thermal Receipt ${docNumber}`,
      });
      if (ok) {
        setPrintStatus("success");
        toast.success(`Thermal receipt ${docNumber} sent to printer`);
        onPrintSuccess?.();
      } else {
        setPrintStatus("failed");
        toast.warning("Unable to open print frame. Please check popup/print permissions.");
        onPrintFail?.();
      }
    } finally {
      setPrinting(false);
    }
  }, [docNumber, onPrintFail, onPrintSuccess, order, sale, settings, toast]);

  useEffect(() => {
    if (!open || !autoPrint || (!sale && !order)) {
      if (!open) {
        autoPrintedKeyRef.current = null;
        setPrintStatus("idle");
      }
      return;
    }
    if (autoPrintedKeyRef.current === docNumber) return;
    autoPrintedKeyRef.current = docNumber;
    const t = window.setTimeout(() => {
      void handlePrint();
    }, 120);
    return () => window.clearTimeout(t);
  }, [autoPrint, docNumber, handlePrint, open, order, sale]);

  if (!open || (!sale && !order)) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-md"
      zIndexClass="z-[140]"
      title={
        <span className="flex items-center gap-2">
          <Receipt className="size-4 text-primary" />
          <span>Thermal Receipt (80mm)</span>
        </span>
      }
      subtitle={`${docNumber} · ${customerName}`}
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={printing}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-60 transition cursor-pointer"
          >
            <Printer className="size-3.5" />
            <span>
              {printing
                ? "Preparing Print…"
                : printStatus === "failed"
                  ? "Retry Print"
                  : "Print Thermal Receipt"}
            </span>
          </button>
        </div>
      }
    >
      {printStatus === "failed" && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          <span>Print frame blocked or failed. Click Retry Print.</span>
          <button
            type="button"
            onClick={handlePrint}
            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer shrink-0"
          >
            Retry Print
          </button>
        </div>
      )}
      <div className="mx-auto w-full max-w-[320px] rounded-2xl border border-stone-300 bg-white p-4 font-mono text-[11px] leading-relaxed text-stone-900 shadow-inner">
        {/* Boutique Header */}
        <div className="border-b border-dashed border-stone-400 pb-2.5 text-center">
          <p className="text-sm font-black tracking-wide text-[#8B2020]">
            {settings.brandName.toUpperCase()}
          </p>
          <p className="text-[10px] text-stone-600">{settings.tagline}</p>
          <p className="mt-0.5 text-[9.5px] text-stone-600">{settings.storeAddress}</p>
          <p className="text-[9.5px] text-stone-600">
            Ph: {settings.contactPhone} · GSTIN: {settings.gstin}
          </p>
          <p className="mt-1 inline-block rounded border border-stone-800 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-stone-900">
            {customerGstin ? "B2B Tax Invoice" : "Retail Invoice"}
          </p>
        </div>

        {/* Walk-in Token Badge (POS only) */}
        {sale?.tokenNumber ? (
          <div className="my-2.5 rounded-lg bg-stone-900 py-1.5 text-center text-xs font-black tracking-wider text-white">
            TOKEN #{sale.tokenNumber}
          </div>
        ) : null}

        {/* Meta */}
        <div className="my-2.5 space-y-0.5 border-b border-dashed border-stone-400 pb-2 text-[10.5px]">
          <div className="flex justify-between gap-2">
            <span className="text-stone-500">Invoice / Ref:</span>
            <span className="font-bold">{docNumber}</span>
          </div>
          {createdAt && (
            <div className="flex justify-between gap-2">
              <span className="text-stone-500">Date (IST):</span>
              <span>{formatISTDateTime(createdAt)}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-stone-500">Customer:</span>
            <span className="font-semibold text-right">{customerName}</span>
          </div>
          {customerPhone && (
            <div className="flex justify-between gap-2">
              <span className="text-stone-500">Phone:</span>
              <span>{customerPhone}</span>
            </div>
          )}
          {customerGstin && (
            <div className="flex justify-between gap-2">
              <span className="text-stone-500">Customer GSTIN:</span>
              <span className="font-bold">{customerGstin}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-stone-500">Payment:</span>
            <span className="font-bold uppercase">{paymentMethod}</span>
          </div>
          {sale?.status === "voided" && (
            <div className="mt-1 rounded bg-rose-100 px-2 py-0.5 text-center text-[10px] font-bold text-rose-700">
              VOIDED RECEIPT
            </div>
          )}
        </div>

        {/* Line Items */}
        <div className="space-y-2 border-b border-dashed border-stone-400 pb-2.5">
          {items.map((item, idx) => {
            const variant = [item.size, item.color].filter(Boolean).join(" / ");
            const lineBreak = proRata.lines[idx];
            const grossLine = round2(item.unitPrice * item.quantity);
            const netLine = lineBreak ? lineBreak.netLineTotal : grossLine;
            const gstRate = lineBreak ? lineBreak.gstRate : item.gstRate ?? 5;
            return (
              <div key={`${item.sku}-${idx}`} className="border-b border-dotted border-stone-200 pb-1.5 last:border-b-0 last:pb-0">
                <div className="flex justify-between gap-2 font-bold">
                  <span className="break-words">{item.name}</span>
                  <span className="shrink-0 tabular-nums">
                    {netLine < grossLine && (
                      <span className="mr-1 text-[9.5px] font-normal text-stone-400 line-through">
                        {formatINR(grossLine)}
                      </span>
                    )}
                    {formatINR(netLine)}
                  </span>
                </div>
                <div className="text-[9.5px] text-stone-600 tabular-nums">
                  {item.quantity} × {formatINR(item.unitPrice)}
                  {variant ? ` · ${variant}` : ""} · HSN {item.hsnCode || "6204"} ({gstRate}% GST)
                </div>
              </div>
            );
          })}
        </div>

        {/* Totals */}
        <div className="mt-2.5 space-y-1 text-[10.5px]">
          <div className="flex justify-between">
            <span className="text-stone-600">Subtotal</span>
            <span className="tabular-nums">{formatINR(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex justify-between font-semibold text-emerald-700">
              <span>Discount</span>
              <span className="tabular-nums">-{formatINR(discountAmount)}</span>
            </div>
          )}
          {order && order.shippingFee > 0 && (
            <div className="flex justify-between">
              <span className="text-stone-600">Shipping</span>
              <span className="tabular-nums">{formatINR(order.shippingFee)}</span>
            </div>
          )}
          {order && order.codFee > 0 && (
            <div className="flex justify-between">
              <span className="text-stone-600">COD Fee</span>
              <span className="tabular-nums">{formatINR(order.codFee)}</span>
            </div>
          )}
          <div className="flex justify-between text-[10px] text-stone-500">
            <span>Taxable Value</span>
            <span className="tabular-nums">{formatINR(taxableSubtotal)}</span>
          </div>
          <div className="flex justify-between text-[10px] text-stone-500">
            <span>{isInterState ? "Included GST (IGST)" : "Included GST (CGST + SGST)"}</span>
            <span className="tabular-nums">{formatINR(gstTotal)}</span>
          </div>
          {roundOff !== 0 && (
            <div className="flex justify-between text-[10px] text-stone-500">
              <span>Round-Off</span>
              <span className="tabular-nums">
                {roundOff > 0 ? "+" : "-"}
                {formatINR(Math.abs(roundOff))}
              </span>
            </div>
          )}
          <div className="mt-1.5 flex justify-between border-t border-stone-900 pt-1.5 text-xs font-black">
            <span>NET PAYABLE</span>
            <span className="tabular-nums">{formatINR(total)}</span>
          </div>
          {creditApplied > 0 && (
            <div className="flex justify-between font-semibold text-[#8B2020]">
              <span>Store Credit ({sale?.creditVoucherCode || "Voucher"})</span>
              <span className="tabular-nums">-{formatINR(creditApplied)}</span>
            </div>
          )}
          {sale && (
            <div className="flex justify-between text-[10.5px] font-semibold text-stone-700">
              <span>Collected ({paymentMethod})</span>
              <span className="tabular-nums">{formatINR(moneyCollected)}</span>
            </div>
          )}
          {sale?.paymentMethod === "Split" && sale.splitBreakdown && (
            <div className="text-right text-[9.5px] text-stone-500 tabular-nums">
              Cash {formatINR(sale.splitBreakdown.cash)} · UPI {formatINR(sale.splitBreakdown.upi)} · Card{" "}
              {formatINR(sale.splitBreakdown.card)}
            </div>
          )}
          {sale?.changeDue !== undefined && sale.changeDue > 0 && (
            <div className="flex justify-between text-[10.5px] text-stone-700">
              <span>Change Returned</span>
              <span className="tabular-nums">{formatINR(sale.changeDue)}</span>
            </div>
          )}
        </div>

        {/* Code128 SVG Barcode */}
        <div className="mt-3 border-t border-dashed border-stone-400 pt-2.5 text-center">
          <svg
            viewBox={`0 0 ${encodedBarcode.totalModules + 12} 38`}
            className="mx-auto h-9 w-48"
            role="img"
            aria-label={`Barcode ${encodedBarcode.value}`}
          >
            <rect width="100%" height="100%" fill="#FFFFFF" />
            {encodedBarcode.bars.map((bar, idx) => (
              <rect
                key={idx}
                x={bar.x + 6}
                y={2}
                width={bar.width}
                height={24}
                fill="#111111"
              />
            ))}
            <text
              x={(encodedBarcode.totalModules + 12) / 2}
              y={35}
              textAnchor="middle"
              fontSize="7"
              fontWeight="700"
              fill="#111111"
            >
              {encodedBarcode.value}
            </text>
          </svg>
          <p className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-bold text-stone-700">
            <CheckCircle2 className="size-3 text-emerald-700" />
            Thank you for shopping at {settings.brandName}!
          </p>
          <p className="text-[9px] text-stone-500">
            Exchange within 7 days with original tags &amp; bill.
          </p>
        </div>
      </div>
    </Modal>
  );
}
