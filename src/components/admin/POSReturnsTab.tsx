"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Scan,
  Search,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import {
  RETURN_REASONS,
  type OrderItem,
  type POSSale,
  type POSReturn,
  type ReturnVoucher,
} from "@/lib/types";
import { useAdminStore } from "@/lib/admin-store";
import { useToast } from "@/components/admin/ui/Toast";
import { ConfirmDialog, Modal } from "@/components/admin/ui/Overlays";
import { SmartSelectionSummary } from "@/components/admin/SmartSelectionSummary";
import { formatISTDateTime, getISTDateKey } from "@/lib/date-utils";
import { calculateSaleDueSummary } from "@/lib/financial-reporting";
import { formatINR, round2 } from "@/lib/pricing";
import { getBarcodeCandidates, sanitizeBarcode } from "@/lib/barcode-scanner";
import { playScanError, playScanSuccess } from "@/lib/audio";
import { enqueueOfflineReturn, isLikelyNetworkError } from "@/lib/pos-offline-queue";

const POSReturnReceipt = dynamic(
  () => import("@/components/admin/POSReturnReceipt").then((m) => m.POSReturnReceipt),
  { ssr: false },
);
const OneStepExchangeModal = dynamic(
  () => import("@/components/admin/POSTab").then((m) => m.OneStepExchangeModal),
  { ssr: false },
);

const RETURNS_PER_PAGE = 25;

type ReturnView = "process" | "history";
type DiscoveryMode = "customer" | "barcode" | "invoice";

interface ReturnCartEntry {
  saleId: string;
  invoiceNumber: string;
  saleItemIndex: number;
  productId: string;
  variantId?: string;
  isCustom?: boolean;
  name: string;
  sku: string;
  size?: string;
  color?: string;
  soldQty: number;
  alreadyReturnedQty: number;
  maxReturnableQty: number;
  quantity: number;
  unitPaidPrice: number;
}

function makeReturnIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pos-ret-${crypto.randomUUID()}`;
  }
  return `pos-ret-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface POSReturnsTabProps {
  onUseCreditInPOS?: (voucherCode: string) => void;
}

export function POSReturnsTab({ onUseCreditInPOS }: POSReturnsTabProps) {
  const { db, apiFetch, recordOfflinePosOutcome } = useAdminStore();
  const { toast } = useToast();
  const submittingReturnRef = useRef(false);

  const posSales = useMemo(
    () => (db?.posSales || []).filter((s) => s.status !== "voided"),
    [db?.posSales],
  );
  const posReturns = useMemo(() => db?.posReturns || [], [db?.posReturns]);
  const vouchers = useMemo(() => db?.returnVouchers || [], [db?.returnVouchers]);

  const [view, setView] = useState<ReturnView>("process");
  const [discoveryMode, setDiscoveryMode] = useState<DiscoveryMode>("customer");

  // Discovery search & filters
  const [customerQuery, setCustomerQuery] = useState("");
  const deferredCustomerQuery = useDeferredValue(customerQuery);
  const [barcodeQuery, setBarcodeQuery] = useState("");
  const deferredBarcodeQuery = useDeferredValue(barcodeQuery);
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const deferredInvoiceQuery = useDeferredValue(invoiceQuery);
  const [dateFilter, setDateFilter] = useState("");
  const [candidateCustomerFilter, setCandidateCustomerFilter] = useState("");
  const [candidateInvoiceFilter, setCandidateInvoiceFilter] = useState("");
  const [onlyReturnableFilter, setOnlyReturnableFilter] = useState(true);

  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);

  // Return Cart State
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [cart, setCart] = useState<ReturnCartEntry[]>([]);
  const [reason, setReason] = useState<string>(RETURN_REASONS[0]);
  const [notes, setNotes] = useState("");
  const [refundMethod, setRefundMethod] = useState<"StoreCredit" | "Cash" | "UPI">(
    "StoreCredit",
  );
  const [restockItems, setRestockItems] = useState(true);
  const [idempotencyKey, setIdempotencyKey] = useState(makeReturnIdempotencyKey);

  // Modals
  const [confirmReturnOpen, setConfirmReturnOpen] = useState(false);
  const [processingReturn, setProcessingReturn] = useState(false);
  const [receiptReturn, setReceiptReturn] = useState<POSReturn | null>(null);
  const [exchangeModalOpen, setExchangeModalOpen] = useState(false);

  const lastReturnScanLockRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  // Global HID hardware barcode scanner inside Returns tab
  useEffect(() => {
    if (view !== "process" || confirmReturnOpen || exchangeModalOpen) return;
    let buffer = "";
    let lastKeyAt = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (now - lastKeyAt > 180) buffer = "";
      lastKeyAt = now;
      if (e.key === "Enter") {
        const clean = sanitizeBarcode(buffer);
        buffer = "";
        if (clean.length >= 4) {
          e.preventDefault();
          const prev = lastReturnScanLockRef.current;
          if (prev.code === clean && now - prev.at < 1200) {
            return;
          }
          lastReturnScanLockRef.current = { code: clean, at: now };

          if (/^POS-/i.test(clean)) {
            playScanSuccess();
            setDiscoveryMode("invoice");
            setInvoiceQuery(clean);
          } else {
            const candidates = getBarcodeCandidates(clean).map((c) => c.toLowerCase());
            const matchedAny = posSales.some((s) =>
              s.items.some((it) => {
                const b = (it.barcode || "").toLowerCase();
                const sk = (it.sku || "").toLowerCase();
                return candidates.some((cand) => b === cand || sk === cand);
              }),
            );
            if (matchedAny) playScanSuccess();
            else playScanError();
            setDiscoveryMode("barcode");
            setBarcodeQuery(clean);
          }
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmReturnOpen, exchangeModalOpen, posSales, view]);

  // History State
  const [historySearch, setHistorySearch] = useState("");
  const deferredHistorySearch = useDeferredValue(historySearch);
  const [historyPage, setHistoryPage] = useState(1);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Set<string>>(new Set());
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [deletingReturns, setDeletingReturns] = useState(false);

  const selectedSale = useMemo(
    () => posSales.find((s) => s.id === selectedSaleId) || null,
    [posSales, selectedSaleId],
  );

  // Compute pro-rata unitPaidPrice & returnable qty per sale item
  const getSaleItemReturnMeta = (sale: POSSale, item: OrderItem) => {
    const soldQty = Math.max(0, Number(item.quantity || 0));
    const alreadyReturnedQty = Math.min(soldQty, Math.max(0, Number(item.returnedQty || 0)));
    const maxReturnableQty = Math.max(0, soldQty - alreadyReturnedQty);
    const totalSaleUnits = Math.max(
      1,
      sale.items.reduce((s, si) => s + Math.max(0, Number(si.quantity || 0)), 0),
    );
    const unitPaidPrice =
      sale.subtotal > 0
        ? round2(item.unitPrice * (sale.total / sale.subtotal))
        : round2(sale.total / totalSaleUnits);
    return { soldQty, alreadyReturnedQty, maxReturnableQty, unitPaidPrice };
  };

  const voucherByCode = useMemo(
    () => new Map(vouchers.map((v) => [v.code.toUpperCase(), v])),
    [vouchers],
  );

  // Mode 1: Grouped by Customer (O(S + V) pre-indexed)
  const customerGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        customerName: string;
        customerPhone: string;
        sales: POSSale[];
        totalSpent: number;
        hasReturnable: boolean;
      }
    >();

    for (const sale of posSales) {
      const key = sale.customerPhone
        ? `phone:${sale.customerPhone}`
        : `name:${sale.customerName || "Walk-in"}-${sale.id}`;
      const existing = map.get(key) || {
        key,
        customerName: sale.customerName || "Walk-in Customer",
        customerPhone: sale.customerPhone || "",
        sales: [],
        totalSpent: 0,
        hasReturnable: false,
      };
      existing.sales.push(sale);
      existing.totalSpent = round2(existing.totalSpent + sale.total);
      if (
        sale.items.some((it) => getSaleItemReturnMeta(sale, it).maxReturnableQty > 0)
      ) {
        existing.hasReturnable = true;
      }
      map.set(key, existing);
    }

    const q = deferredCustomerQuery.trim().toLowerCase();
    const list = Array.from(map.values());
    if (!q) return list;

    const matchedVoucherInvoices = new Set<string>();
    const matchedVoucherPhones = new Set<string>();
    const matchedVoucherNames = new Set<string>();
    for (const v of vouchers) {
      if (v.code.toLowerCase().includes(q)) {
        if (v.sourceInvoiceNumber) matchedVoucherInvoices.add(v.sourceInvoiceNumber);
        if (v.customerPhone) matchedVoucherPhones.add(v.customerPhone);
        if (v.customerName) matchedVoucherNames.add(v.customerName.toLowerCase());
      }
    }

    return list.filter(
      (g) =>
        g.customerName.toLowerCase().includes(q) ||
        g.customerPhone.toLowerCase().includes(q) ||
        (g.customerPhone && matchedVoucherPhones.has(g.customerPhone)) ||
        matchedVoucherNames.has(g.customerName.toLowerCase()) ||
        g.sales.some(
          (s) =>
            matchedVoucherInvoices.has(s.invoiceNumber) ||
            s.invoiceNumber.toLowerCase().includes(q) ||
            (s.creditVoucherCode || "").toLowerCase().includes(q) ||
            s.items.some(
              (it) =>
                it.name.toLowerCase().includes(q) ||
                it.sku.toLowerCase().includes(q) ||
                (it.barcode || "").toLowerCase().includes(q),
            ),
        ),
    );
  }, [posSales, vouchers, deferredCustomerQuery]);

  // Mode 2: Product Barcode / Walk-in Candidate Matches
  const barcodeMatches = useMemo(() => {
    const q = deferredBarcodeQuery.trim().toLowerCase();
    const matches: Array<{ sale: POSSale; item: OrderItem; saleItemIndex: number }> = [];

    for (const sale of posSales) {
      if (dateFilter.trim()) {
        const key = getISTDateKey(sale.createdAt);
        if (!key.includes(dateFilter.trim())) continue;
      }
      if (candidateCustomerFilter.trim()) {
        const cq = candidateCustomerFilter.trim().toLowerCase();
        if (
          !sale.customerName.toLowerCase().includes(cq) &&
          !(sale.customerPhone || "").toLowerCase().includes(cq)
        ) {
          continue;
        }
      }
      if (candidateInvoiceFilter.trim()) {
        if (
          !sale.invoiceNumber
            .toLowerCase()
            .includes(candidateInvoiceFilter.trim().toLowerCase())
        ) {
          continue;
        }
      }

      sale.items.forEach((item, idx) => {
        const meta = getSaleItemReturnMeta(sale, item);
        if (onlyReturnableFilter && meta.maxReturnableQty <= 0) return;

        if (!q) {
          matches.push({ sale, item, saleItemIndex: idx });
          return;
        }

        const hit =
          (item.barcode || "").toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q);
        if (hit) matches.push({ sale, item, saleItemIndex: idx });
      });
    }

    return matches;
  }, [
    posSales,
    deferredBarcodeQuery,
    dateFilter,
    candidateCustomerFilter,
    candidateInvoiceFilter,
    onlyReturnableFilter,
  ]);

  // Mode 3: Invoice / Token Match
  const invoiceMatches = useMemo(() => {
    const q = deferredInvoiceQuery.trim().toLowerCase();
    if (!q) return posSales.slice(0, 6);
    const cleanToken = q.replace(/^#/, "");
    return posSales.filter(
      (s) =>
        s.invoiceNumber.toLowerCase().includes(q) ||
        String(s.tokenNumber) === cleanToken ||
        s.id.toLowerCase().includes(q),
    );
  }, [posSales, deferredInvoiceQuery]);

  const addSaleItemToReturnCart = (
    sale: POSSale,
    item: OrderItem,
    saleItemIndex: number,
  ) => {
    const meta = getSaleItemReturnMeta(sale, item);
    if (meta.maxReturnableQty <= 0) {
      toast.warning(`${item.name} in ${sale.invoiceNumber} has already been fully returned.`);
      return;
    }

    // Backend processes one POS sale per return transaction; switch cleanly if user selects a different invoice
    if (selectedSaleId && selectedSaleId !== sale.id && cart.length > 0) {
      setCart([
        {
          saleId: sale.id,
          invoiceNumber: sale.invoiceNumber,
          saleItemIndex,
          productId: item.productId,
          variantId: item.variantId,
          isCustom: item.isCustom,
          name: item.name,
          sku: item.sku,
          size: item.size,
          color: item.color,
          soldQty: meta.soldQty,
          alreadyReturnedQty: meta.alreadyReturnedQty,
          maxReturnableQty: meta.maxReturnableQty,
          quantity: 1,
          unitPaidPrice: meta.unitPaidPrice,
        },
      ]);
      setSelectedSaleId(sale.id);
      setIdempotencyKey(makeReturnIdempotencyKey());
      toast.info(`Switched return cart to invoice ${sale.invoiceNumber}`);
      return;
    }

    setSelectedSaleId(sale.id);
    const existingIdx = cart.findIndex(
      (c) => c.saleId === sale.id && c.saleItemIndex === saleItemIndex,
    );
    if (existingIdx >= 0) {
      const existing = cart[existingIdx];
      if (existing.quantity >= existing.maxReturnableQty) {
        toast.warning(
          `Max returnable qty (${existing.maxReturnableQty}) reached for ${existing.name}.`,
        );
        return;
      }
      setCart((prev) =>
        prev.map((c, idx) =>
          idx === existingIdx ? { ...c, quantity: c.quantity + 1 } : c,
        ),
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          saleId: sale.id,
          invoiceNumber: sale.invoiceNumber,
          saleItemIndex,
          productId: item.productId,
          variantId: item.variantId,
          isCustom: item.isCustom,
          name: item.name,
          sku: item.sku,
          size: item.size,
          color: item.color,
          soldQty: meta.soldQty,
          alreadyReturnedQty: meta.alreadyReturnedQty,
          maxReturnableQty: meta.maxReturnableQty,
          quantity: 1,
          unitPaidPrice: meta.unitPaidPrice,
        },
      ]);
    }
    setIdempotencyKey(makeReturnIdempotencyKey());
  };

  const updateCartQty = (idx: number, delta: number) => {
    const item = cart[idx];
    if (!item) return;
    const nextQty = item.quantity + delta;
    if (nextQty <= 0) {
      const nextCart = cart.filter((_, i) => i !== idx);
      setCart(nextCart);
      if (nextCart.length === 0) {
        setSelectedSaleId(null);
      }
      return;
    }
    if (nextQty > item.maxReturnableQty) {
      toast.warning(
        `Cannot exceed sold minus already returned (${item.maxReturnableQty}).`,
      );
      return;
    }
    setCart((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, quantity: nextQty } : it)),
    );
  };

  const priorReturnsOnSelectedSale = useMemo(() => {
    if (!selectedSale) return [];
    return posReturns.filter((r) => r.posSaleId === selectedSale.id);
  }, [selectedSale, posReturns]);

  const priorRefundsOnSelectedSale = useMemo(
    () =>
      priorReturnsOnSelectedSale.reduce((sum, r) => round2(sum + r.totalRefund), 0),
    [priorReturnsOnSelectedSale],
  );

  const priorCashRefundsOnSelectedSale = useMemo(
    () =>
      priorReturnsOnSelectedSale
        .filter((r) => r.refundMethod !== "StoreCredit")
        .reduce(
          (sum, r) =>
            round2(
              sum +
                Math.max(
                  0,
                  round2(
                    r.totalRefund -
                      Number(r.dueOffsetAmount || 0) -
                      Number(r.exchangeCreditApplied || 0),
                  ),
                ),
            ),
          0,
        ),
    [priorReturnsOnSelectedSale],
  );

  const rawRefundTotal = useMemo(() => {
    if (!selectedSale) {
      return round2(cart.reduce((sum, it) => sum + round2(it.unitPaidPrice * it.quantity), 0));
    }
    const totalSaleUnits = Math.max(
      1,
      selectedSale.items.reduce((s, si) => s + Math.max(0, Number(si.quantity || 0)), 0),
    );
    return round2(
      cart.reduce((sum, it) => {
        const saleItem = selectedSale.items[it.saleItemIndex];
        const lineRefund =
          saleItem && selectedSale.subtotal > 0
            ? round2((saleItem.unitPrice * it.quantity) * (selectedSale.total / selectedSale.subtotal))
            : saleItem
              ? round2((selectedSale.total / totalSaleUnits) * it.quantity)
              : round2(it.unitPaidPrice * it.quantity);
        return sum + lineRefund;
      }, 0),
    );
  }, [cart, selectedSale]);

  const maxRemainingRefund = useMemo(() => {
    if (!selectedSale) return rawRefundTotal;
    return round2(Math.max(0, selectedSale.total - priorRefundsOnSelectedSale));
  }, [selectedSale, priorRefundsOnSelectedSale, rawRefundTotal]);

  const maxRemainingCashRefund = useMemo(() => {
    if (!selectedSale) return rawRefundTotal;
    const saleCashCollected =
      selectedSale.paymentMethod === "Due"
        ? typeof selectedSale.moneyCollected === "number" &&
          Number.isFinite(selectedSale.moneyCollected)
          ? selectedSale.moneyCollected
          : 0
        : typeof selectedSale.moneyCollected === "number" &&
            Number.isFinite(selectedSale.moneyCollected)
          ? selectedSale.moneyCollected
          : round2(Math.max(0, selectedSale.total - (selectedSale.creditApplied || 0)));
    return round2(Math.max(0, saleCashCollected - priorCashRefundsOnSelectedSale));
  }, [selectedSale, priorCashRefundsOnSelectedSale, rawRefundTotal]);

  const cappedRefundTotal = useMemo(() => {
    if (!selectedSale) return rawRefundTotal;
    let total = round2(Math.min(rawRefundTotal, maxRemainingRefund));
    const allLinesFullyReturned = selectedSale.items.every((si, idx) => {
      const prevRet = Math.max(0, Number(si.returnedQty || 0));
      const nowRet = cart
        .filter((c) => c.saleItemIndex === idx)
        .reduce((s, c) => s + c.quantity, 0);
      return prevRet + nowRet >= Math.max(0, Math.floor(si.quantity || 0));
    });
    const totalCartUnits = cart.reduce((s, c) => s + c.quantity, 0);
    if (
      allLinesFullyReturned &&
      maxRemainingRefund > total &&
      round2(maxRemainingRefund - total) <= 0.05 * Math.max(1, totalCartUnits)
    ) {
      total = maxRemainingRefund;
    }
    return total;
  }, [cart, maxRemainingRefund, rawRefundTotal, selectedSale]);

  const unpaidDueBeforeReturn = useMemo(() => {
    if (!selectedSale) return 0;
    return calculateSaleDueSummary(selectedSale, posReturns).balanceDue;
  }, [posReturns, selectedSale]);

  const dueOffsetAmount = useMemo(
    () => round2(Math.min(cappedRefundTotal, unpaidDueBeforeReturn)),
    [cappedRefundTotal, unpaidDueBeforeReturn],
  );

  const netRefundAfterDue = useMemo(
    () => round2(Math.max(0, cappedRefundTotal - dueOffsetAmount)),
    [cappedRefundTotal, dueOffsetAmount],
  );

  const exceedsCashCap = useMemo(
    () =>
      Boolean(
        selectedSale &&
          refundMethod !== "StoreCredit" &&
          netRefundAfterDue > maxRemainingCashRefund,
      ),
    [selectedSale, refundMethod, netRefundAfterDue, maxRemainingCashRefund],
  );

  const handleSubmitReturn = async () => {
    if (submittingReturnRef.current || processingReturn) return;
    if (!selectedSale || cart.length === 0) return;
    if (exceedsCashCap) {
      toast.warning(
        `${refundMethod} refund (${formatINR(netRefundAfterDue)}) exceeds remaining cash/UPI/card collected (${formatINR(maxRemainingCashRefund)}). Switch to Store Credit.`,
      );
      return;
    }
    const requestPayload = {
      idempotencyKey,
      posSaleId: selectedSale.id,
      items: cart.map((c) => ({
        saleItemIndex: c.saleItemIndex,
        productId: c.productId,
        variantId: c.variantId,
        name: c.name,
        sku: c.sku,
        quantity: c.quantity,
      })),
      reason,
      notes: notes.trim() || undefined,
      refundMethod,
      restockItems,
      customerId: selectedSale.customerId,
      customerName: selectedSale.customerName,
      customerPhone: selectedSale.customerPhone,
    };

    const queueReturnOffline = async () => {
      const nowIso = new Date().toISOString();
      const previewCreditCode =
        refundMethod === "StoreCredit" && netRefundAfterDue > 0
          ? `TC-OFF-${Date.now().toString(36).toUpperCase().slice(-6)}`
          : undefined;
      const localPreviewReturn: POSReturn = {
        id: idempotencyKey,
        returnNumber: `OFF-RET-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        idempotencyKey,
        posSaleId: selectedSale.id,
        invoiceNumber: selectedSale.invoiceNumber,
        customerId: selectedSale.customerId,
        customerName: selectedSale.customerName,
        customerPhone: selectedSale.customerPhone,
        items: cart.map((c) => ({
          saleItemIndex: c.saleItemIndex,
          productId: c.productId,
          variantId: c.variantId,
          isCustom: c.isCustom,
          name: c.name,
          sku: c.sku,
          size: c.size,
          color: c.color,
          quantity: c.quantity,
          unitPaidPrice: c.unitPaidPrice,
          lineRefund: round2(c.unitPaidPrice * c.quantity),
        })),
        totalRefund: cappedRefundTotal,
        dueOffsetAmount: dueOffsetAmount > 0 ? dueOffsetAmount : undefined,
        reason,
        notes: notes.trim() || undefined,
        refundMethod,
        voucherCode: previewCreditCode,
        restockItems,
        createdAt: nowIso,
      };
      await enqueueOfflineReturn({
        id: idempotencyKey,
        queuedAt: nowIso,
        retryCount: 0,
        status: "pending",
        invoiceNumber: selectedSale.invoiceNumber,
        customerName: selectedSale.customerName,
        refundAmount: netRefundAfterDue,
        refundMode: refundMethod,
        previewCreditCode,
        payload: requestPayload,
      });
      recordOfflinePosOutcome("/api/admin/pos/returns", { posReturn: localPreviewReturn });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("teena-offline-queue-updated"));
      }
      setConfirmReturnOpen(false);
      setCart([]);
      setSelectedSaleId(null);
      setNotes("");
      setIdempotencyKey(makeReturnIdempotencyKey());
      toast.info(
        previewCreditCode
          ? `Offline: Return queued (${previewCreditCode}). Will sync to cloud automatically when back online.`
          : `Offline: Return for ${selectedSale.invoiceNumber} queued for cloud sync.`,
      );
    };

    submittingReturnRef.current = true;
    setProcessingReturn(true);
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        await queueReturnOffline();
        return;
      }

      const data = await apiFetch<{
        posReturn: POSReturn;
        voucher?: ReturnVoucher;
        duplicate?: boolean;
      }>("/api/admin/pos/returns", {
        method: "POST",
        silent: true,
        body: JSON.stringify(requestPayload),
      });

      setConfirmReturnOpen(false);
      setReceiptReturn(data.posReturn);
      setCart([]);
      setSelectedSaleId(null);
      setNotes("");
      setIdempotencyKey(makeReturnIdempotencyKey());
      toast.success(
        data.voucher
          ? `Return ${data.posReturn.returnNumber} processed · Voucher ${data.voucher.code} issued`
          : `Return ${data.posReturn.returnNumber} processed via ${refundMethod}`,
      );
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        await queueReturnOffline();
      } else {
        toast.error((err as Error).message || "Failed to process return.");
      }
    } finally {
      submittingReturnRef.current = false;
      setProcessingReturn(false);
    }
  };

  // History filtering, pagination & selection
  const filteredHistory = useMemo(() => {
    const q = deferredHistorySearch.trim().toLowerCase();
    if (!q) return posReturns;
    return posReturns.filter(
      (r) =>
        r.returnNumber.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        (r.customerPhone || "").toLowerCase().includes(q) ||
        (r.voucherCode || "").toLowerCase().includes(q) ||
        r.items.some(
          (it) =>
            it.name.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q),
        ),
    );
  }, [posReturns, deferredHistorySearch]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / RETURNS_PER_PAGE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedHistory = useMemo(() => {
    const start = (safeHistoryPage - 1) * RETURNS_PER_PAGE;
    return filteredHistory.slice(start, start + RETURNS_PER_PAGE);
  }, [filteredHistory, safeHistoryPage]);

  const selectedHistoryRecords = useMemo(
    () => filteredHistory.filter((r) => selectedHistoryIds.has(r.id)),
    [filteredHistory, selectedHistoryIds],
  );

  const selectedHistoryRefundTotal = useMemo(
    () =>
      round2(
        selectedHistoryRecords.reduce((sum, r) => sum + r.totalRefund, 0),
      ),
    [selectedHistoryRecords],
  );

  const handleConfirmDeleteReturns = async () => {
    if (!deleteTargetIds || deleteTargetIds.length === 0) return;
    setDeletingReturns(true);
    try {
      if (deleteTargetIds.length === 1) {
        await apiFetch(`/api/admin/pos/returns/${deleteTargetIds[0]}`, {
          method: "DELETE",
        });
      } else {
        await apiFetch("/api/admin/pos/returns/bulk-delete", {
          method: "POST",
          body: JSON.stringify({ ids: deleteTargetIds }),
        });
      }
      toast.success(`Deleted ${deleteTargetIds.length} return record(s)`);
      setSelectedHistoryIds(new Set());
      setDeleteTargetIds(null);
    } catch {
      // handled
    } finally {
      setDeletingReturns(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-1.5 rounded-xl border border-border bg-muted/80 p-1">
          <button
            type="button"
            onClick={() => setView("process")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              view === "process"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
            }`}
          >
            <RotateCcw className="size-3.5" />
            <span>Process Return</span>
          </button>
          <button
            type="button"
            onClick={() => setView("history")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              view === "history"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-[var(--surface-hover)] hover:text-foreground"
            }`}
          >
            <History className="size-3.5" />
            <span className="tabular-nums">Return History ({posReturns.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="hidden lg:inline text-xs font-medium text-muted-foreground">
            Pro-rata historical net unit pricing &amp; strict returnable quantity enforcement
          </span>
          <button
            type="button"
            onClick={() => setExchangeModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] transition cursor-pointer"
          >
            <ArrowLeftRight className="size-3.5" />
            <span>1-Step Direct Exchange (Return + New Item)</span>
          </button>
        </div>
      </div>

      {/* VIEW 1: PROCESS RETURN */}
      {view === "process" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left: 3 Discovery Modes */}
          <div className="xl:col-span-7 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
              {(
                [
                  { id: "customer", label: "By Customer", icon: User },
                  { id: "barcode", label: "By Barcode / Walk-in", icon: Scan },
                  { id: "invoice", label: "By Invoice / Token", icon: QrCode },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = discoveryMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDiscoveryMode(m.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <Icon className="size-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* MODE 1: BY CUSTOMER */}
            {discoveryMode === "customer" && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <input
                    type="text"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Search customer name, phone, invoice #, or SKU…"
                    className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                <div className="max-h-[520px] overflow-y-auto admin-scrollbar space-y-2.5">
                  {customerGroups.length === 0 ? (
                    <div className="py-12 text-center text-xs text-muted-foreground">
                      No matching customer purchases found.
                    </div>
                  ) : (
                    customerGroups.slice(0, 60).map((group) => {
                      const expanded = expandedCustomerKey === group.key;
                      return (
                        <div
                          key={group.key}
                          className="rounded-xl border border-border bg-[var(--surface-subtle)] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCustomerKey(expanded ? null : group.key)
                            }
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--surface-hover)] transition cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {expanded ? (
                                <ChevronDown className="size-4 text-primary shrink-0" />
                              ) : (
                                <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-foreground">
                                  {group.customerName}
                                </p>
                                <p className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                  {group.customerPhone || "Walk-in"} · {group.sales.length}{" "}
                                  invoice{group.sales.length === 1 ? "" : "s"}
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0 space-y-0.5">
                              <p className="text-xs font-black text-foreground tabular-nums">
                                {formatINR(group.totalSpent)}
                              </p>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                  group.hasReturnable
                                    ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                    : "border-border bg-muted text-muted-foreground"
                                }`}
                              >
                                {group.hasReturnable ? "Returnable" : "Fully Returned"}
                              </span>
                            </div>
                          </button>

                          {expanded && (
                            <div className="border-t border-border bg-card p-3 space-y-3">
                              {group.sales.map((sale) => (
                                <div
                                  key={sale.id}
                                  className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                      <span className="font-extrabold text-foreground">
                                        {sale.invoiceNumber}
                                      </span>
                                      <span className="rounded-full bg-primary/12 border border-primary/25 px-2 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                                        Token #{sale.tokenNumber}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      {formatISTDateTime(sale.createdAt)} ·{" "}
                                      <strong className="text-foreground">{formatINR(sale.total)}</strong>
                                    </span>
                                  </div>
                                  <div className="divide-y divide-border/70">
                                    {sale.items.map((item, idx) => {
                                      const meta = getSaleItemReturnMeta(sale, item);
                                      return (
                                        <div
                                          key={`${item.sku}-${idx}`}
                                          className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <p className="truncate font-bold text-foreground">
                                              {item.name}
                                            </p>
                                            <p className="text-[10.5px] text-muted-foreground tabular-nums">
                                              {item.sku} · Sold: {meta.soldQty} · Returned:{" "}
                                              {meta.alreadyReturnedQty} · Left:{" "}
                                              <strong className="text-foreground">{meta.maxReturnableQty}</strong> · Net Paid:{" "}
                                              <strong className="text-foreground">
                                                {formatINR(meta.unitPaidPrice)}
                                              </strong>
                                            </p>
                                          </div>
                                          <button
                                            type="button"
                                            disabled={meta.maxReturnableQty <= 0}
                                            onClick={() =>
                                              addSaleItemToReturnCart(sale, item, idx)
                                            }
                                            className="shrink-0 rounded-lg bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer tabular-nums"
                                          >
                                            {meta.maxReturnableQty <= 0
                                              ? "Returned"
                                              : `Return (${meta.maxReturnableQty})`}
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* MODE 2: BY BARCODE / WALK-IN */}
            {discoveryMode === "barcode" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative sm:col-span-2">
                    <Scan className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-primary" />
                    <input
                      type="text"
                      value={barcodeQuery}
                      onChange={(e) => setBarcodeQuery(e.target.value)}
                      placeholder="Scan item barcode, enter SKU or garment name…"
                      className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
                    />
                  </div>
                  <div className="relative">
                    <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                    <input
                      type="date"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      aria-label="Filter by sale date"
                      className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-8 pr-2 py-1.5 text-xs text-foreground outline-none focus:bg-card focus:border-primary"
                    />
                  </div>
                  <input
                    type="text"
                    value={candidateCustomerFilter}
                    onChange={(e) => setCandidateCustomerFilter(e.target.value)}
                    placeholder="Filter customer name/phone…"
                    className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary"
                  />
                  <input
                    type="text"
                    value={candidateInvoiceFilter}
                    onChange={(e) => setCandidateInvoiceFilter(e.target.value)}
                    placeholder="Filter invoice # (POS-2026-...)"
                    className="rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary"
                  />
                  <label className="flex items-center gap-2 px-2 text-xs font-semibold text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyReturnableFilter}
                      onChange={(e) => setOnlyReturnableFilter(e.target.checked)}
                      className="size-4 accent-primary cursor-pointer"
                    />
                    <span>Only returnable items</span>
                  </label>
                </div>

                <div className="max-h-[440px] overflow-y-auto admin-scrollbar divide-y divide-border/70 rounded-xl border border-border bg-card">
                  {barcodeMatches.length === 0 ? (
                    <div className="py-12 text-center text-xs text-muted-foreground">
                      No matching sold items found for these filters.
                    </div>
                  ) : (
                    barcodeMatches.map(({ sale, item, saleItemIndex }) => {
                      const meta = getSaleItemReturnMeta(sale, item);
                      return (
                        <div
                          key={`${sale.id}-${saleItemIndex}`}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-[var(--surface-hover)] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-foreground">
                              {item.name}{" "}
                              <span className="font-mono text-[10px] text-muted-foreground">
                                ({item.sku})
                              </span>
                            </p>
                            <p className="text-[10.5px] text-muted-foreground tabular-nums">
                              {sale.invoiceNumber} · {sale.customerName} · Sold: {meta.soldQty} · Left: {meta.maxReturnableQty} · Net Paid:{" "}
                              <strong className="text-foreground">{formatINR(meta.unitPaidPrice)}</strong>
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={meta.maxReturnableQty <= 0}
                            onClick={() => addSaleItemToReturnCart(sale, item, saleItemIndex)}
                            className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer tabular-nums"
                          >
                            {meta.maxReturnableQty <= 0
                              ? "Returned"
                              : `Select (${meta.maxReturnableQty} left)`}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* MODE 3: BY INVOICE / TOKEN */}
            {discoveryMode === "invoice" && (
              <div className="space-y-3">
                <div className="relative">
                  <QrCode className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-primary" />
                  <input
                    type="text"
                    value={invoiceQuery}
                    onChange={(e) => setInvoiceQuery(e.target.value)}
                    placeholder="Enter Invoice # (e.g. POS-2026-001) or Token #…"
                    className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                <div className="max-h-[480px] overflow-y-auto admin-scrollbar space-y-3">
                  {invoiceMatches.length === 0 ? (
                    <div className="py-12 text-center text-xs text-muted-foreground">
                      No matching POS invoices or tokens found.
                    </div>
                  ) : (
                    invoiceMatches.map((sale) => (
                      <div
                        key={sale.id}
                        className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-border pb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-foreground">
                              {sale.invoiceNumber}
                            </span>
                            <span className="rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold text-primary-foreground tabular-nums">
                              Token #{sale.tokenNumber}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {sale.customerName} · <strong className="text-foreground">{formatINR(sale.total)}</strong>
                          </span>
                        </div>
                        <div className="divide-y divide-border/70">
                          {sale.items.map((item, idx) => {
                            const meta = getSaleItemReturnMeta(sale, item);
                            return (
                              <div
                                key={`${item.sku}-${idx}`}
                                className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs"
                              >
                                <div>
                                  <p className="font-bold text-foreground">{item.name}</p>
                                  <p className="text-[10.5px] text-muted-foreground tabular-nums">
                                    Sold: {meta.soldQty} · Returned: {meta.alreadyReturnedQty} · Left:{" "}
                                    <strong className="text-foreground">{meta.maxReturnableQty}</strong> · Net:{" "}
                                    <strong className="text-foreground">{formatINR(meta.unitPaidPrice)}</strong>
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={meta.maxReturnableQty <= 0}
                                  onClick={() => addSaleItemToReturnCart(sale, item, idx)}
                                  className="rounded-lg bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow-2xs hover:bg-[var(--primary-hover)] disabled:opacity-40 transition cursor-pointer tabular-nums"
                                >
                                  {meta.maxReturnableQty <= 0
                                    ? "Returned"
                                    : `Add (${meta.maxReturnableQty})`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right: Return Cart & Settlement */}
          <div className="xl:col-span-5 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">Return Cart</h3>
                <p className="text-[11px] text-muted-foreground">
                  {selectedSale
                    ? `${selectedSale.invoiceNumber} · ${selectedSale.customerName}`
                    : "Select an item from a past POS sale"}
                </p>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setSelectedSaleId(null);
                  }}
                  className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                <Package className="mx-auto size-9 text-muted-foreground/40 mb-2" />
                <p className="font-bold text-foreground">No items queued for return</p>
                <p className="mt-1">
                  Find the original bill on the left and click Return on any item.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto admin-scrollbar">
                  {cart.map((item, idx) => (
                    <div
                      key={`${item.sku}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-[var(--surface-subtle)] p-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold text-foreground">{item.name}</p>
                        <p className="text-[10.5px] text-muted-foreground tabular-nums">
                          Pro-rata Paid: {formatINR(item.unitPaidPrice)} · Max:{" "}
                          {item.maxReturnableQty}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, -1)}
                          aria-label="Decrease return quantity"
                          className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-card hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="w-6 text-center font-black tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, 1)}
                          aria-label="Increase return quantity"
                          className="flex size-6 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-card hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                      <span className="min-w-[68px] text-right font-black text-foreground tabular-nums">
                        {formatINR(round2(item.unitPaidPrice * item.quantity))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Return Reason & Notes */}
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="mb-1 block font-bold text-muted-foreground">
                      Return Reason
                    </label>
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 font-semibold text-foreground outline-none focus:bg-card focus:border-primary"
                    >
                      {RETURN_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block font-bold text-muted-foreground">
                      Refund Settlement Method
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            id: "StoreCredit",
                            label: "Store Credit",
                            activeClass: "border-emerald-600 bg-emerald-600 text-white shadow-xs",
                          },
                          {
                            id: "Cash",
                            label: "Cash",
                            activeClass: "border-teal-600 bg-teal-600 text-white shadow-xs",
                          },
                          {
                            id: "UPI",
                            label: "UPI",
                            activeClass: "border-indigo-600 bg-indigo-600 text-white shadow-xs",
                          },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setRefundMethod(m.id)}
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            refundMethod === m.id
                              ? m.activeClass
                              : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-foreground hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 rounded-xl border border-border bg-[var(--surface-subtle)] p-2.5 font-semibold text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={restockItems}
                      onChange={(e) => setRestockItems(e.target.checked)}
                      className="size-4 accent-primary cursor-pointer"
                    />
                    <span>Restock returned units back into inventory</span>
                  </label>

                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional inspection or exchange notes…"
                    className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] px-3 py-2 text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                {/* Refund Total & Cash/Credit Cap Enforcement */}
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    exceedsCashCap
                      ? "border-rose-500/40 bg-rose-500/10"
                      : "border-emerald-500/30 bg-emerald-500/10"
                  }`}
                >
                  <div
                    className={`flex justify-between font-black text-sm ${
                      exceedsCashCap
                        ? "text-rose-700 dark:text-rose-300"
                        : "text-emerald-800 dark:text-emerald-300"
                    }`}
                  >
                    <span>
                      {refundMethod === "StoreCredit"
                        ? "Store Credit Voucher Value"
                        : `Total ${refundMethod} Refund`}
                    </span>
                    <span className="tabular-nums">{formatINR(netRefundAfterDue)}</span>
                  </div>
                  {dueOffsetAmount > 0 && (
                    <p className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                      First offsets {formatINR(dueOffsetAmount)} unpaid due on {selectedSale?.invoiceNumber} (Gross return: {formatINR(cappedRefundTotal)})
                    </p>
                  )}
                  {selectedSale && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground tabular-nums">
                      <span>Bill Refund Cap Left: {formatINR(maxRemainingRefund)}</span>
                      <span>Cash/UPI Cash-Out Left: {formatINR(maxRemainingCashRefund)}</span>
                    </div>
                  )}
                  {exceedsCashCap ? (
                    <div className="space-y-1.5 pt-1 text-[11px] text-rose-700 dark:text-rose-300">
                      <p className="font-semibold">
                        {refundMethod} refund ({formatINR(netRefundAfterDue)}) exceeds remaining
                        cash/UPI/card collected on {selectedSale?.invoiceNumber} (
                        {formatINR(maxRemainingCashRefund)}). Issue Store Credit instead.
                      </p>
                      <button
                        type="button"
                        onClick={() => setRefundMethod("StoreCredit")}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition cursor-pointer"
                      >
                        Switch to Store Credit
                      </button>
                    </div>
                  ) : (
                    refundMethod === "StoreCredit" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <p className="text-[10.5px] text-emerald-700 dark:text-emerald-400">
                          {netRefundAfterDue > 0
                            ? "Generates instant TC-CR-XXXX voucher usable immediately at POS."
                            : "Return value settles unpaid due in full; no extra credit voucher needed."}
                        </p>
                      </div>
                    )
                  )}
                </div>

                <button
                  type="button"
                  disabled={exceedsCashCap || cappedRefundTotal <= 0}
                  onClick={() => setConfirmReturnOpen(true)}
                  className="w-full rounded-xl bg-primary py-3 text-sm font-extrabold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
                >
                  Review &amp; Confirm Return →
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: RETURN HISTORY */}
      {view === "history" && (
        <div className="space-y-3">
          <SmartSelectionSummary
            selectedCount={selectedHistoryIds.size}
            selectedLabel="Returns"
            metrics={[
              {
                label: "Refund Value",
                value: formatINR(selectedHistoryRefundTotal),
                highlight: "brand",
              },
            ]}
            onClear={() => setSelectedHistoryIds(new Set())}
            actions={
              <button
                type="button"
                onClick={() => setDeleteTargetIds(Array.from(selectedHistoryIds))}
                className="inline-flex items-center gap-1 rounded-xl bg-destructive px-3 py-1.5 text-xs font-bold text-destructive-foreground hover:opacity-90 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Delete Selected</span>
              </button>
            }
          />

          <div className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
            <div className="border-b border-border bg-[var(--surface-subtle)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setHistoryPage(1);
                  }}
                  placeholder="Search return #, invoice #, customer, voucher TC-CR-…"
                  className="w-full rounded-xl border border-[var(--input)] bg-card pl-9 pr-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <span className="text-xs font-bold text-muted-foreground tabular-nums">
                {filteredHistory.length} return{filteredHistory.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="border-b border-border bg-[var(--surface-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-center w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all returns"
                        checked={
                          filteredHistory.length > 0 &&
                          selectedHistoryIds.size === filteredHistory.length
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedHistoryIds(new Set(filteredHistory.map((r) => r.id)));
                          } else {
                            setSelectedHistoryIds(new Set());
                          }
                        }}
                        className="size-4 accent-primary cursor-pointer"
                      />
                    </th>
                    <th className="px-4 py-3">Return # / Date</th>
                    <th className="px-4 py-3">Orig. Invoice</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Items &amp; Reason</th>
                    <th className="px-4 py-3">Settlement / Voucher</th>
                    <th className="px-4 py-3 text-right">Refund</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {paginatedHistory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-muted-foreground">
                        No POS return records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedHistory.map((ret) => {
                      const checked = selectedHistoryIds.has(ret.id);
                      const voucher = ret.voucherCode
                        ? voucherByCode.get(ret.voucherCode.toUpperCase())
                        : undefined;
                      const canUseVoucher =
                        Boolean(voucher && voucher.status === "active" && voucher.remainingBalance > 0);
                      const settlementPillClass =
                        ret.refundMethod === "StoreCredit"
                          ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          : ret.refundMethod === "UPI"
                            ? "border-indigo-500/30 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"
                            : "border-teal-500/30 bg-teal-500/12 text-teal-700 dark:text-teal-300";
                      return (
                        <tr
                          key={ret.id}
                          className={`transition-colors hover:bg-[var(--surface-hover)] ${
                            checked ? "bg-primary/[0.06]" : ""
                          }`}
                        >
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Select ${ret.returnNumber}`}
                              checked={checked}
                              onChange={(e) => {
                                const next = new Set(selectedHistoryIds);
                                if (e.target.checked) next.add(ret.id);
                                else next.delete(ret.id);
                                setSelectedHistoryIds(next);
                              }}
                              className="size-4 accent-primary cursor-pointer"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-extrabold text-foreground">{ret.returnNumber}</p>
                            <p className="text-[10.5px] text-muted-foreground tabular-nums">
                              {formatISTDateTime(ret.createdAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-foreground">
                            {ret.invoiceNumber}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-bold text-foreground">{ret.customerName}</p>
                            <p className="font-mono text-[10.5px] text-muted-foreground">
                              {ret.customerPhone || "Walk-in"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-foreground">
                              {ret.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}
                            </p>
                            <p className="text-[10.5px] text-muted-foreground">
                              {ret.reason} · {ret.restockItems ? "Restocked" : "Not restocked"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${settlementPillClass}`}
                            >
                              {ret.refundMethod}
                            </span>
                            {ret.voucherCode && (
                              <div className="mt-0.5 space-y-0.5 text-[10.5px] tabular-nums">
                                <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                  {ret.voucherCode}
                                  {voucher ? ` (${formatINR(voucher.remainingBalance)} left)` : ""}
                                </p>
                                {voucher && voucher.originalAmount > voucher.remainingBalance && (
                                  <p className="text-[10px] text-muted-foreground">
                                    Used: {formatINR(round2(voucher.originalAmount - voucher.remainingBalance))}
                                    {(() => {
                                      const usedRefs = voucher.ledger
                                        .filter((l) => l.type === "CREDIT_USED" && l.reference)
                                        .map((l) => l.reference);
                                      return usedRefs.length > 0 ? ` · ${usedRefs.join(", ")}` : "";
                                    })()}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-black text-primary tabular-nums">
                            {formatINR(ret.totalRefund)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {canUseVoucher && onUseCreditInPOS && ret.voucherCode && (
                                <button
                                  type="button"
                                  onClick={() => onUseCreditInPOS(ret.voucherCode!)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                                >
                                  <Sparkles className="size-3" />
                                  <span>Use in POS</span>
                                  <ArrowRight className="size-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setReceiptReturn(ret)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
                              >
                                <Printer className="size-3" />
                                <span>Slip</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTargetIds([ret.id])}
                                aria-label={`Delete ${ret.returnNumber}`}
                                title={`Delete ${ret.returnNumber}`}
                                className="inline-flex size-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {totalHistoryPages > 1 && (
              <div className="flex items-center justify-between border-t border-border bg-[var(--surface-subtle)] px-4 py-3 text-xs">
                <p className="text-muted-foreground tabular-nums">
                  Showing{" "}
                  <strong className="text-foreground">
                    {(safeHistoryPage - 1) * RETURNS_PER_PAGE + 1}–
                    {Math.min(safeHistoryPage * RETURNS_PER_PAGE, filteredHistory.length)}
                  </strong>{" "}
                  of <strong className="text-foreground">{filteredHistory.length}</strong> returns
                  (Page {safeHistoryPage} of {totalHistoryPages})
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeHistoryPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="size-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeHistoryPage >= totalHistoryPages}
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 font-bold text-foreground hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Return Modal */}
      <Modal
        open={confirmReturnOpen}
        onClose={() => !processingReturn && setConfirmReturnOpen(false)}
        maxWidthClass="max-w-md"
        title="Confirm POS Return"
        subtitle={
          selectedSale
            ? `${selectedSale.invoiceNumber} · ${selectedSale.customerName}`
            : undefined
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={processingReturn}
              onClick={() => setConfirmReturnOpen(false)}
              className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-semibold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={processingReturn || exceedsCashCap || cappedRefundTotal <= 0}
              onClick={() => void handleSubmitReturn()}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
            >
              <CheckCircle2 className="size-3.5" />
              <span>{processingReturn ? "Processing…" : "Confirm Return"}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3 space-y-1.5">
            {cart.map((c, idx) => (
              <div key={`${c.saleId}-${c.sku}-${idx}`} className="flex justify-between">
                <span>
                  {c.name} ×{c.quantity}
                </span>
                <span className="font-bold tabular-nums">
                  {formatINR(round2(c.unitPaidPrice * c.quantity))}
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-2 font-black text-sm">
              <span>Total Refund ({refundMethod})</span>
              <span className="text-primary tabular-nums">{formatINR(cappedRefundTotal)}</span>
            </div>
          </div>
          <p className="text-muted-foreground">
            Reason: <strong className="text-foreground">{reason}</strong> · Inventory Restock:{" "}
            <strong className="text-foreground">{restockItems ? "Yes" : "No"}</strong>
          </p>
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTargetIds && deleteTargetIds.length > 0)}
        variant="danger"
        loading={deletingReturns}
        title="Delete Return Record(s)?"
        message={`This will permanently remove ${deleteTargetIds?.length || 0} return log(s) from history.`}
        confirmLabel="Delete"
        onCancel={() => setDeleteTargetIds(null)}
        onConfirm={() => void handleConfirmDeleteReturns()}
      />

      {/* POSReturnReceipt Modal with "Use Credit in POS" handoff */}
      <POSReturnReceipt
        open={Boolean(receiptReturn)}
        posReturn={receiptReturn}
        onClose={() => setReceiptReturn(null)}
        onUseCreditInPOS={onUseCreditInPOS}
      />

      {/* Direct 1-Step Exchange Modal (Return Item -> Replacement Item -> Pay/Refund Difference) */}
      <OneStepExchangeModal
        open={exchangeModalOpen}
        onClose={() => setExchangeModalOpen(false)}
      />
    </div>
  );
}
