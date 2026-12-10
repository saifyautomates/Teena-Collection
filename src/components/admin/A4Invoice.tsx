"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Printer } from "lucide-react";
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
import { buildA4InvoiceHtml, printHtmlDocument } from "@/lib/print-utils";

const FALLBACK_SETTINGS = {
  brandName: "Teena Collection",
  tagline: "Designer Suits & Handloom Sarees",
  storeAddress: "Teena Collection, Kota, Rajasthan",
  contactPhone: "+91 98765 43210",
  contactEmail: "jackxparrowww@gmail.com",
  gstin: "08AABCT1234F1Z5",
} as StoreSettings;

export interface A4InvoiceProps {
  open: boolean;
  order?: Order | null;
  posSale?: POSSale | null;
  autoPrint?: boolean;
  onPrintSuccess?: () => void;
  onPrintFail?: () => void;
  onClose: () => void;
}

export function A4Invoice({
  open,
  order,
  posSale,
  autoPrint = false,
  onPrintSuccess,
  onPrintFail,
  onClose,
}: A4InvoiceProps) {
  const { db } = useAdminStore();
  const { toast } = useToast();
  const [printing, setPrinting] = useState(false);
  const [printStatus, setPrintStatus] = useState<"idle" | "printing" | "success" | "failed">("idle");
  const autoPrintedKeyRef = useRef<string | null>(null);

  const settings = db?.settings || FALLBACK_SETTINGS;
  const docNumber = order?.orderNumber || posSale?.invoiceNumber || "INV-000";
  const createdAt = order?.createdAt || posSale?.createdAt || "";
  const customerName = order?.customerName || posSale?.customerName || "Walk-in Customer";
  const customerPhone = order?.customerPhone || posSale?.customerPhone || "";
  const customerGstin = normalizeGstin(posSale?.customerGstin || order?.customerGstin);
  const sellerStateCode = extractGstinStateCode(settings.gstin) || "08";
  const buyerStateCode = customerGstin ? extractGstinStateCode(customerGstin) : undefined;
  const isInterState = Boolean(buyerStateCode && buyerStateCode !== sellerStateCode);
  const address = order?.shippingAddress || "Boutique Counter Purchase";
  const paymentMethod = order?.paymentMethod || posSale?.paymentMethod || "Cash";
  const items = useMemo(() => order?.items || posSale?.items || [], [order, posSale]);

  const subtotal = order?.subtotal ?? posSale?.subtotal ?? 0;
  const discountAmount = order?.discountAmount ?? posSale?.discountAmount ?? 0;
  const shippingFee = order?.shippingFee ?? 0;
  const codFee = order?.codFee ?? 0;
  const creditApplied = posSale?.creditApplied ?? 0;
  const roundOff = posSale?.roundOff ?? 0;
  const total = order?.total ?? posSale?.total ?? 0;

  const encodedBarcode = useMemo(() => encodeCode128B(docNumber), [docNumber]);

  const gstSummary = useMemo(() => {
    const netGoodsTotal = posSale
      ? round2(Math.max(0, total - roundOff))
      : Math.max(0, round2(subtotal - discountAmount));
    const proRata = calculateProRataLineBreakdowns(
      items.map((item) => ({
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        gstRate: item.gstRate,
      })),
      netGoodsTotal,
    );
    const rows = items.map((item, idx) => {
      const breakdown = proRata.lines[idx] ?? {
        index: idx,
        grossLineTotal: round2(item.unitPrice * item.quantity),
        netLineTotal: round2(item.unitPrice * item.quantity),
        gstRate: item.gstRate ?? 5,
        taxableAmount: round2(item.unitPrice * item.quantity),
        gstAmount: 0,
        cgst: 0,
        sgst: 0,
      };
      return { item, breakdown };
    });
    return {
      rows,
      taxable: posSale?.taxableSubtotal ?? proRata.taxableSubtotal,
      gst: posSale?.gstTotal ?? order?.gstTotal ?? proRata.gstTotal,
    };
  }, [items, order?.gstTotal, posSale, total, roundOff, subtotal, discountAmount]);

  const handlePrint = useCallback(async () => {
    setPrinting(true);
    setPrintStatus("printing");
    try {
      const html = buildA4InvoiceHtml({ order, posSale, settings });
      // Try QZ Tray silent print if QZ Tray desktop bridge is active
      const qz = (window as unknown as {
        qz?: {
          websocket: { isActive: () => boolean; connect: () => Promise<void> };
          printers: { getDefault: () => Promise<string> };
          configs: { create: (printer: string, opts?: Record<string, unknown>) => unknown };
          print: (cfg: unknown, data: unknown[]) => Promise<void>;
        };
      }).qz;
      if (qz) {
        try {
          if (!qz.websocket.isActive()) {
            await qz.websocket.connect();
          }
          const printerName = await qz.printers.getDefault();
          const cfg = qz.configs.create(printerName, { units: "mm", size: { width: 210, height: 297 } });
          await qz.print(cfg, [{ type: "html", format: "plain", data: html }]);
          setPrintStatus("success");
          toast.success(`A4 Invoice ${docNumber} sent via QZ Tray (${printerName})`);
          onPrintSuccess?.();
          return;
        } catch {
          // Fall back to standard browser print frame
        }
      }

      const ok = await printHtmlDocument(html, {
        pageSize: "a4",
        title: `Tax Invoice ${docNumber}`,
      });
      if (ok) {
        setPrintStatus("success");
        toast.success(`A4 Invoice ${docNumber} sent to printer`);
        onPrintSuccess?.();
      } else {
        setPrintStatus("failed");
        toast.warning("Unable to open print frame. Please check print permissions.");
        onPrintFail?.();
      }
    } finally {
      setPrinting(false);
    }
  }, [docNumber, onPrintFail, onPrintSuccess, order, posSale, settings, toast]);

  useEffect(() => {
    if (!open || !autoPrint || (!order && !posSale)) {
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
  }, [autoPrint, docNumber, handlePrint, open, order, posSale]);

  if (!open || (!order && !posSale)) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
      zIndexClass="z-[140]"
      title={
        <span className="flex items-center gap-2">
          <FileText className="size-4 text-primary" />
          <span>A4 Tax Invoice Preview</span>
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
                ? "Preparing A4…"
                : printStatus === "failed"
                  ? "Retry A4 Print"
                  : "Print A4 Invoice"}
            </span>
          </button>
        </div>
      }
    >
      <div className="mx-auto rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 text-xs text-stone-900 shadow-sm">
        {/* Boutique Letterhead */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#8B2020] pb-5">
          <div>
            <h3 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#8B2020]">
              {settings.brandName}
            </h3>
            <p className="text-xs font-medium text-stone-600">{settings.tagline}</p>
            <p className="mt-2 text-[11px] text-stone-600">{settings.storeAddress}</p>
            <p className="text-[11px] text-stone-600">
              Phone: {settings.contactPhone} · Email: {settings.contactEmail}
            </p>
            <p className="mt-1 text-[11px] font-bold text-stone-800">
              GSTIN: {settings.gstin}
            </p>
          </div>

          <div className="sm:text-right">
            <span className="inline-block rounded-md bg-[#8B2020] px-3 py-1 text-[11px] font-extrabold tracking-widest text-white uppercase">
              {customerGstin ? "B2B TAX INVOICE" : "RETAIL TAX INVOICE"}
            </span>
            <p className="mt-2 text-sm font-extrabold text-stone-900">{docNumber}</p>
            {createdAt && (
              <p className="text-[11px] text-stone-500">
                Date (IST): {formatISTDateTime(createdAt)}
              </p>
            )}
            <svg
              viewBox={`0 0 ${encodedBarcode.totalModules + 12} 36`}
              className="mt-2 h-8 w-40 sm:ml-auto"
              role="img"
              aria-label={`Invoice Barcode ${encodedBarcode.value}`}
            >
              <rect width="100%" height="100%" fill="#FFFFFF" />
              {encodedBarcode.bars.map((bar, idx) => (
                <rect
                  key={idx}
                  x={bar.x + 6}
                  y={2}
                  width={bar.width}
                  height={22}
                  fill="#111111"
                />
              ))}
              <text
                x={(encodedBarcode.totalModules + 12) / 2}
                y={33}
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="700"
                fill="#111111"
              >
                {encodedBarcode.value}
              </text>
            </svg>
          </div>
        </div>

        {/* Billed To & Payment Info */}
        <div className="my-5 grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] p-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E565F]">
              Billed To
            </p>
            <p className="mt-1 text-sm font-bold text-stone-900">{customerName}</p>
            {customerPhone && <p className="text-[11px] text-stone-700">{customerPhone}</p>}
            {customerGstin && (
              <p className="mt-0.5 font-mono text-[11px] font-bold text-stone-900">
                Customer GSTIN: {customerGstin}
              </p>
            )}
            {order?.customerEmail && (
              <p className="text-[11px] text-stone-600">{order.customerEmail}</p>
            )}
            <p className="mt-1 text-[11px] text-stone-600">{address}</p>
          </div>

          <div className="sm:text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E565F]">
              Payment &amp; Fulfillment
            </p>
            <p className="mt-1 text-sm font-bold text-stone-900">
              {order ? `${order.channel} Order` : "Boutique POS Counter"}
            </p>
            <p className="text-[11px] text-stone-700">
              Mode: <span className="font-semibold">{paymentMethod}</span>
              {order?.paymentStatus ? ` (${order.paymentStatus.toUpperCase()})` : " (PAID)"}
            </p>
            {order?.shiprocket?.awb && (
              <p className="text-[11px] text-stone-600">
                AWB: {order.shiprocket.awb} ({order.shiprocket.courier || "Courier"})
              </p>
            )}
          </div>
        </div>

        {/* Line Items Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#8B2020] text-[10.5px] font-bold uppercase tracking-wider text-white">
                <th className="px-2.5 py-2.5 text-center">#</th>
                <th className="px-3 py-2.5">Item &amp; Description</th>
                <th className="px-2.5 py-2.5 text-center">HSN</th>
                <th className="px-2.5 py-2.5 text-center">Qty</th>
                <th className="px-2.5 py-2.5 text-right">Taxable</th>
                {isInterState ? (
                  <th className="px-2.5 py-2.5 text-right" colSpan={2}>
                    IGST
                  </th>
                ) : (
                  <>
                    <th className="px-2.5 py-2.5 text-right">CGST</th>
                    <th className="px-2.5 py-2.5 text-right">SGST</th>
                  </>
                )}
                <th className="px-3 py-2.5 text-right">Net Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {gstSummary.rows.map(({ item, breakdown }, idx) => {
                const variant = [item.size, item.color].filter(Boolean).join(" / ");
                return (
                  <tr key={`${item.sku}-${idx}`}>
                    <td className="px-2.5 py-2.5 text-center font-semibold text-stone-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-stone-900">{item.name}</p>
                      <p className="text-[10.5px] text-stone-500">
                        SKU: {item.sku}
                        {variant ? ` · ${variant}` : ""}
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono text-[11px]">
                      {item.hsnCode || "6204"}
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-bold tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">
                      {formatINR(breakdown.taxableAmount)}
                    </td>
                    {isInterState ? (
                      <td
                        className="px-2.5 py-2.5 text-right tabular-nums text-stone-600"
                        colSpan={2}
                      >
                        {formatINR(breakdown.gstAmount)}
                        <span className="block text-[9px]">({breakdown.gstRate}%)</span>
                      </td>
                    ) : (
                      <>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-stone-600">
                          {formatINR(breakdown.cgst)}
                          <span className="block text-[9px]">({breakdown.gstRate / 2}%)</span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-stone-600">
                          {formatINR(breakdown.sgst)}
                          <span className="block text-[9px]">({breakdown.gstRate / 2}%)</span>
                        </td>
                      </>
                    )}
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-stone-900">
                      {breakdown.netLineTotal < breakdown.grossLineTotal && (
                        <span className="mr-1.5 text-[10px] font-normal text-stone-400 line-through">
                          {formatINR(breakdown.grossLineTotal)}
                        </span>
                      )}
                      {formatINR(breakdown.netLineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer Terms & Summary */}
        <div className="mt-6 flex flex-col sm:flex-row justify-between gap-6">
          <div className="max-w-sm space-y-1 text-[11px] text-stone-600">
            <p className="font-bold text-stone-900">Terms &amp; Boutique Declaration</p>
            <p>• Prices are inclusive of applicable GST under Indian Tax Regulations.</p>
            <p>• Exchanges accepted within 7 days with original tags &amp; invoice.</p>
            <p>• Handloom silk, organza &amp; zardozi garments require dry-clean care only.</p>
          </div>

          <div className="min-w-[260px] space-y-1.5 rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] p-4">
            <div className="flex justify-between">
              <span className="text-stone-600">Items Subtotal</span>
              <span className="font-semibold tabular-nums">{formatINR(subtotal)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between font-semibold text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums">-{formatINR(discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[11px] text-stone-500">
              <span>Taxable Value</span>
              <span className="tabular-nums">{formatINR(gstSummary.taxable)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-stone-500">
              <span>{isInterState ? "Total GST (IGST)" : "Total GST (CGST + SGST)"}</span>
              <span className="tabular-nums">{formatINR(gstSummary.gst)}</span>
            </div>
            {roundOff !== 0 && (
              <div className="flex justify-between text-[11px] text-stone-500">
                <span>Round-Off</span>
                <span className="tabular-nums">
                  {roundOff > 0 ? "+" : "-"}
                  {formatINR(Math.abs(roundOff))}
                </span>
              </div>
            )}
            {shippingFee > 0 && (
              <div className="flex justify-between">
                <span className="text-stone-600">Shipping</span>
                <span className="tabular-nums">{formatINR(shippingFee)}</span>
              </div>
            )}
            {codFee > 0 && (
              <div className="flex justify-between">
                <span className="text-stone-600">COD Handling</span>
                <span className="tabular-nums">{formatINR(codFee)}</span>
              </div>
            )}
            <div className="mt-2 flex justify-between border-t-2 border-[#8B2020] pt-2 text-sm font-black text-stone-900">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatINR(total)}</span>
            </div>
            {creditApplied > 0 && (
              <div className="flex justify-between font-semibold text-[#8B2020]">
                <span>Store Credit ({posSale?.creditVoucherCode || "Voucher"})</span>
                <span className="tabular-nums">-{formatINR(creditApplied)}</span>
              </div>
            )}
            {posSale && (
              <div className="flex justify-between text-[11px] text-stone-600">
                <span>Paid at Counter</span>
                <span className="font-bold tabular-nums">{formatINR(posSale.moneyCollected)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
