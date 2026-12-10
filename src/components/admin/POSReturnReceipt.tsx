"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Copy, Printer, RotateCcw, Sparkles } from "lucide-react";
import type { POSReturn, StoreSettings } from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { Modal } from "@/components/admin/ui/Overlays";
import { encodeCode128B } from "@/lib/barcode-svg";
import { formatISTDateTime } from "@/lib/date-utils";
import { formatINR } from "@/lib/pricing";
import { buildPosReturnReceiptHtml, printHtmlDocument } from "@/lib/print-utils";

const FALLBACK_SETTINGS = {
  brandName: "Teena Collection",
  tagline: "Designer Suits & Handloom Sarees",
  storeAddress: "Teena Collection, Kota, Rajasthan",
  contactPhone: "+91 98765 43210",
  contactEmail: "jackxparrowww@gmail.com",
  gstin: "08AABCT1234F1Z5",
} as StoreSettings;

export interface POSReturnReceiptProps {
  open: boolean;
  posReturn?: POSReturn | null;
  autoPrint?: boolean;
  onClose: () => void;
  onUseCreditInPOS?: (voucherCode: string) => void;
}

export function POSReturnReceipt({
  open,
  posReturn,
  autoPrint = false,
  onClose,
  onUseCreditInPOS,
}: POSReturnReceiptProps) {
  const { db } = useAdminStore();
  const { toast } = useToast();
  const [printing, setPrinting] = useState(false);
  const [copied, setCopied] = useState(false);
  const autoPrintedKeyRef = useRef<string | null>(null);

  const settings = db?.settings || FALLBACK_SETTINGS;
  const voucherCode = posReturn?.voucherCode || "";
  const encodedToken = useMemo(
    () => encodeCode128B(voucherCode || posReturn?.returnNumber || "RET-POS"),
    [voucherCode, posReturn?.returnNumber],
  );

  const handlePrint = useCallback(async () => {
    if (!posReturn) return;
    setPrinting(true);
    try {
      const html = buildPosReturnReceiptHtml({ posReturn, settings });
      const ok = await printHtmlDocument(html, {
        pageSize: "thermal-80",
        title: `Return Slip ${posReturn.returnNumber}`,
      });
      if (ok) {
        toast.success(`Return slip ${posReturn.returnNumber} sent to printer`);
      } else {
        toast.warning("Unable to open print frame.");
      }
    } finally {
      setPrinting(false);
    }
  }, [posReturn, settings, toast]);

  useEffect(() => {
    if (!open || !autoPrint || !posReturn) {
      if (!open) autoPrintedKeyRef.current = null;
      return;
    }
    if (autoPrintedKeyRef.current === posReturn.returnNumber) return;
    autoPrintedKeyRef.current = posReturn.returnNumber;
    const t = window.setTimeout(() => {
      void handlePrint();
    }, 120);
    return () => window.clearTimeout(t);
  }, [autoPrint, handlePrint, open, posReturn]);

  if (!open || !posReturn) return null;

  const isStoreCredit = posReturn.refundMethod === "StoreCredit" && Boolean(posReturn.voucherCode);

  const handleCopy = async () => {
    if (!voucherCode) return;
    try {
      await navigator.clipboard.writeText(voucherCode);
      setCopied(true);
      toast.success(`Copied voucher token: ${voucherCode}`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.info(`Voucher Token: ${voucherCode}`);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-md"
      zIndexClass="z-[140]"
      title={
        <span className="flex items-center gap-2">
          <RotateCcw className="size-4 text-primary" />
          <span>{isStoreCredit ? "Return & Store Credit Voucher" : "POS Return Receipt"}</span>
        </span>
      }
      subtitle={`${posReturn.returnNumber} · Orig. ${posReturn.invoiceNumber}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {isStoreCredit && onUseCreditInPOS ? (
            <button
              type="button"
              onClick={() => {
                onUseCreditInPOS(posReturn.voucherCode!);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition cursor-pointer"
            >
              <Sparkles className="size-3.5" />
              <span>Use Credit in POS</span>
              <ArrowRight className="size-3.5" />
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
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
              <span>{printing ? "Printing…" : "Print Slip"}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="mx-auto w-full max-w-[320px] rounded-2xl border border-stone-300 bg-white p-4 font-mono text-[11px] leading-relaxed text-stone-900 shadow-inner">
        <div className="border-b border-dashed border-stone-400 pb-2 text-center">
          <p className="text-sm font-black tracking-wide text-[#8B2020]">
            {settings.brandName.toUpperCase()}
          </p>
          <p className="mt-0.5 inline-block rounded border border-stone-900 px-2 py-0.5 text-[9.5px] font-extrabold uppercase">
            {isStoreCredit ? "Store Credit / Exchange Voucher" : "POS Return Receipt"}
          </p>
          <p className="mt-1 text-[9.5px] text-stone-500">{settings.storeAddress}</p>
        </div>

        {isStoreCredit && (
          <div className="my-3 rounded-xl border-2 border-dashed border-emerald-600 bg-emerald-50/70 p-3 text-center">
            <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-800">
              Store Credit Value
            </p>
            <p className="my-0.5 text-2xl font-black text-emerald-700 tabular-nums">
              {formatINR(posReturn.totalRefund)}
            </p>
            <div className="mt-1.5 flex items-center justify-center gap-1.5 rounded-full border border-emerald-500 bg-white px-3 py-1">
              <span className="font-mono text-xs font-black tracking-wider text-emerald-950">
                {voucherCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy voucher code"
                className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </button>
            </div>
          </div>
        )}

        <div className="space-y-0.5 border-b border-dashed border-stone-400 pb-2 text-[10.5px]">
          <div className="flex justify-between">
            <span className="text-stone-500">Return #:</span>
            <span className="font-bold">{posReturn.returnNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-stone-500">Orig. Invoice:</span>
            <span className="font-semibold">{posReturn.invoiceNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-stone-500">Date (IST):</span>
            <span>{formatISTDateTime(posReturn.createdAt)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-stone-500">Customer:</span>
            <span className="font-semibold">{posReturn.customerName}</span>
          </div>
          {posReturn.customerPhone && (
            <div className="flex justify-between">
              <span className="text-stone-500">Phone:</span>
              <span>{posReturn.customerPhone}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-stone-500">Reason:</span>
            <span>{posReturn.reason}</span>
          </div>
        </div>

        <div className="my-2.5 space-y-1.5 border-b border-dashed border-stone-400 pb-2">
          {posReturn.items.map((item, idx) => (
            <div key={`${item.sku}-${idx}`}>
              <div className="flex justify-between gap-2 font-bold">
                <span>{item.name}</span>
                <span className="tabular-nums">{formatINR(item.lineRefund)}</span>
              </div>
              <div className="text-[9.5px] text-stone-600 tabular-nums">
                {item.quantity} × {formatINR(item.unitPaidPrice)} · {item.sku}
                {[item.size, item.color].filter(Boolean).join("/") ? ` (${[item.size, item.color].filter(Boolean).join("/")})` : ""}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 text-[10.5px]">
          <div className="flex justify-between text-xs font-black">
            <span>TOTAL REFUND</span>
            <span className="tabular-nums">{formatINR(posReturn.totalRefund)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-stone-500">Settlement Mode:</span>
            <span className="font-bold uppercase">{posReturn.refundMethod}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-stone-500">Inventory Restocked:</span>
            <span className="font-bold">{posReturn.restockItems ? "Yes" : "No"}</span>
          </div>
        </div>

        <div className="mt-3 border-t border-dashed border-stone-400 pt-2.5 text-center">
          <svg
            viewBox={`0 0 ${encodedToken.totalModules + 12} 36`}
            className="mx-auto h-8 w-44"
            role="img"
            aria-label={`Barcode ${encodedToken.value}`}
          >
            <rect width="100%" height="100%" fill="#FFFFFF" />
            {encodedToken.bars.map((bar, idx) => (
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
              x={(encodedToken.totalModules + 12) / 2}
              y={33}
              textAnchor="middle"
              fontSize="6.5"
              fontWeight="700"
              fill="#111111"
            >
              {encodedToken.value}
            </text>
          </svg>
          <p className="mt-1 text-[9px] text-stone-500">
            Valid across all collections at {settings.brandName}.
          </p>
        </div>
      </div>
    </Modal>
  );
}
