import type { Order, POSSale, POSReturn, StoreSettings } from "./types";
import { renderBarcodeSvgString } from "./barcode-svg";
import { formatISTDateTime } from "./date-utils";
import {
  calculateProRataLineBreakdowns,
  extractGstinStateCode,
  formatINR,
  normalizeGstin,
  round2,
} from "./pricing";

/**
 * Hidden <iframe> + CSS @page Print Dispatcher for Teena Collection.
 * Supports 80mm thermal receipts, A4 tax invoices, multi-size barcode label sheets,
 * 4x6/A4 order shipping labels, and dispatch manifests.
 * Zero external print libraries required.
 */

export type PrintPageSize =
  | "thermal-80"
  | "a4"
  | "label-4x6"
  | "label-50x25"
  | "label-50x30"
  | "label-38x25"
  | `label-custom:${number}x${number}`;

function escHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getPageCss(pageSize: string, margin?: string): string {
  if (pageSize === "thermal-80" || pageSize === "80mm") {
    return `@page { size: 80mm auto; margin: ${margin ?? "2mm"}; }`;
  }
  if (pageSize === "label-4x6") {
    return `@page { size: 101.6mm 152.4mm; margin: ${margin ?? "3mm"}; }`;
  }
  if (pageSize === "label-50x25") {
    return `@page { size: 50mm 25mm; margin: ${margin ?? "0mm"}; }`;
  }
  if (pageSize === "label-50x30") {
    return `@page { size: 50mm 30mm; margin: ${margin ?? "0mm"}; }`;
  }
  if (pageSize === "label-38x25") {
    return `@page { size: 38mm 25mm; margin: ${margin ?? "0mm"}; }`;
  }
  if (pageSize.startsWith("label-custom:")) {
    const dims = pageSize.slice("label-custom:".length).split("x");
    const w = Math.max(15, Math.min(210, Number(dims[0]) || 50));
    const h = Math.max(10, Math.min(297, Number(dims[1]) || 30));
    return `@page { size: ${w}mm ${h}mm; margin: ${margin ?? "0mm"}; }`;
  }
  return `@page { size: A4; margin: ${margin ?? "10mm"}; }`;
}

export function buildFullPrintHtml(
  htmlBody: string,
  options: {
    pageSize?: PrintPageSize | string;
    margin?: string;
    title?: string;
    extraCss?: string;
  } = {},
): string {
  const pageSize = options.pageSize || "a4";
  const pageCss = getPageCss(pageSize, options.margin);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escHtml(options.title || "Teena Collection Print")}</title>
<style>
  ${pageCss}
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  ${options.extraCss || ""}
</style>
</head>
<body>${htmlBody}</body>
</html>`;
}

export async function printHtmlDocument(
  htmlBody: string,
  options: {
    pageSize?: PrintPageSize | string;
    margin?: string;
    title?: string;
    extraCss?: string;
    isAuto?: boolean;
  } = {},
): Promise<boolean> {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return false;
  }

  // Never open a blocking OS native print dialog automatically inside webdriver/headless sessions
  if (options.isAuto && typeof navigator !== "undefined" && navigator.webdriver) {
    return false;
  }

  const fullHtml = buildFullPrintHtml(htmlBody, options);

  // Clean up any leftover print frames before spawning a new one
  document
    .querySelectorAll('iframe[data-teena-print-frame="1"]')
    .forEach((node) => node.remove());

  return new Promise<boolean>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("data-teena-print-frame", "1");
    iframe.tabIndex = -1;
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        window.focus();
      } catch {
        // ignore
      }
      setTimeout(() => {
        iframe.remove();
      }, 300);
    };

    const hardSafetyTimer = setTimeout(() => {
      cleanup();
      resolve(false);
    }, 5000);

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          clearTimeout(hardSafetyTimer);
          cleanup();
          resolve(false);
          return;
        }
        win.onafterprint = () => {
          clearTimeout(hardSafetyTimer);
          cleanup();
          resolve(true);
        };
        setTimeout(() => {
          try {
            win.print();
            clearTimeout(hardSafetyTimer);
            setTimeout(() => {
              cleanup();
              resolve(true);
            }, 900);
          } catch {
            clearTimeout(hardSafetyTimer);
            cleanup();
            resolve(false);
          }
        }, 120);
      } catch {
        clearTimeout(hardSafetyTimer);
        cleanup();
        resolve(false);
      }
    };

    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      clearTimeout(hardSafetyTimer);
      cleanup();
      resolve(false);
      return;
    }
    doc.open();
    doc.write(fullHtml);
    doc.close();
  });
}

export function buildThermalReceiptHtml({
  sale,
  order,
  settings,
}: {
  sale?: POSSale | null;
  order?: Order | null;
  settings: StoreSettings;
}): string {
  const docNumber = sale?.invoiceNumber || order?.orderNumber || "POS-000";
  const customerName = sale?.customerName || order?.customerName || "Walk-in Customer";
  const customerPhone = sale?.customerPhone || order?.customerPhone || "";
  const customerGstin = normalizeGstin(sale?.customerGstin || order?.customerGstin);
  const sellerStateCode = extractGstinStateCode(settings.gstin) || "08";
  const buyerStateCode = customerGstin ? extractGstinStateCode(customerGstin) : undefined;
  const isInterState = Boolean(buyerStateCode && buyerStateCode !== sellerStateCode);
  const createdAt = sale?.createdAt || order?.createdAt || new Date().toISOString();
  const items = sale?.items || order?.items || [];
  const subtotal = sale?.subtotal ?? order?.subtotal ?? 0;
  const discountAmount = sale?.discountAmount ?? order?.discountAmount ?? 0;
  const creditApplied = sale?.creditApplied ?? 0;
  const roundOff = sale?.roundOff ?? 0;
  const total = sale?.total ?? order?.total ?? 0;
  const netGoodsTotal = sale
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
  const taxableSubtotal = sale?.taxableSubtotal ?? proRata.taxableSubtotal;
  const gstTotal = sale?.gstTotal ?? order?.gstTotal ?? proRata.gstTotal;
  const moneyCollected = sale?.moneyCollected ?? (order?.paymentStatus === "paid" ? order.total : 0);
  const paymentMethod = sale?.paymentMethod || order?.paymentMethod || "Cash";

  const rowsHtml = items
    .map((item, idx) => {
      const variant = [item.size, item.color].filter(Boolean).join(" / ");
      const lineBreak = proRata.lines[idx];
      const grossLine = round2(item.unitPrice * item.quantity);
      const netLine = lineBreak ? lineBreak.netLineTotal : grossLine;
      const gstRate = lineBreak ? lineBreak.gstRate : item.gstRate ?? 5;
      return `<div style="margin-bottom:6px;border-bottom:1px dashed #e5e5e5;padding-bottom:4px;">
        <div style="display:flex;justify-content:space-between;gap:6px;font-weight:600;font-size:11px;">
          <span>${escHtml(item.name)}</span>
          <span style="white-space:nowrap;">${
            netLine < grossLine
              ? `<span style="text-decoration:line-through;color:#888;font-weight:400;margin-right:4px;">${escHtml(formatINR(grossLine))}</span>`
              : ""
          }${escHtml(formatINR(netLine))}</span>
        </div>
        <div style="font-size:10px;color:#555;">
          ${item.quantity} × ${escHtml(formatINR(item.unitPrice))}${variant ? ` · ${escHtml(variant)}` : ""}
        </div>
      </div>`;
    })
    .join("");

  return `
    <div style="width:74mm;margin:0 auto;padding:4px 2px;font-size:11px;line-height:1.4;color:#111;">
      <div style="text-align:center;border-bottom:1px dashed #222;padding-bottom:8px;margin-bottom:8px;">
        <div style="font-size:16px;font-weight:800;letter-spacing:0.5px;">${escHtml(settings.brandName)}</div>
        <div style="font-size:10px;color:#444;">${escHtml(settings.tagline)}</div>
        <div style="font-size:10px;color:#444;">${escHtml(settings.storeAddress)}</div>
        <div style="font-size:10px;color:#444;">Ph: ${escHtml(settings.contactPhone)}</div>
        <div style="margin-top:4px;display:inline-block;border:1px solid #222;padding:1px 6px;font-size:9px;font-weight:800;text-transform:uppercase;">Boutique Receipt</div>
      </div>

      ${
        sale?.tokenNumber
          ? `<div style="text-align:center;background:#111;color:#fff;padding:4px 8px;border-radius:4px;font-weight:700;font-size:13px;margin-bottom:8px;">TOKEN #${sale.tokenNumber}</div>`
          : ""
      }

      <div style="font-size:10px;margin-bottom:8px;border-bottom:1px dashed #222;padding-bottom:6px;">
        <div style="display:flex;justify-content:space-between;"><span>Invoice:</span><strong>${escHtml(docNumber)}</strong></div>
        <div style="display:flex;justify-content:space-between;"><span>Date (IST):</span><span>${escHtml(formatISTDateTime(createdAt))}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Customer:</span><span>${escHtml(customerName)}</span></div>
        ${customerPhone ? `<div style="display:flex;justify-content:space-between;"><span>Phone:</span><span>${escHtml(customerPhone)}</span></div>` : ""}
        <div style="display:flex;justify-content:space-between;"><span>Payment:</span><span>${escHtml(paymentMethod)}</span></div>
        ${
          sale?.status === "voided"
            ? `<div style="margin-top:4px;background:#fee2e2;color:#b91c1c;text-align:center;font-weight:700;padding:2px 4px;border-radius:3px;">VOIDED RECEIPT</div>`
            : ""
        }
      </div>

      <div style="margin-bottom:8px;">${rowsHtml}</div>

      <div style="border-top:1px dashed #222;padding-top:6px;font-size:11px;">
        <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${escHtml(formatINR(subtotal))}</span></div>
        ${
          discountAmount > 0
            ? `<div style="display:flex;justify-content:space-between;"><span>${
                sale?.couponCode
                  ? `Coupon (${escHtml(sale.couponCode)})`
                  : sale?.discountType === "percentage" && sale.discountValue > 0
                    ? `Discount (${sale.discountValue}%)`
                    : sale?.discountType === "fixed" && sale.discountValue > 0
                      ? `Discount (Fixed)`
                      : "Discount"
              }</span><span>-${escHtml(formatINR(discountAmount))}</span></div>`
            : ""
        }
        ${order && order.shippingFee > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Shipping</span><span>${escHtml(formatINR(order.shippingFee))}</span></div>` : ""}
        ${order && order.codFee > 0 ? `<div style="display:flex;justify-content:space-between;"><span>COD Fee</span><span>${escHtml(formatINR(order.codFee))}</span></div>` : ""}
        ${roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;font-size:10px;color:#555;"><span>Round-Off</span><span>${roundOff > 0 ? "+" : "-"}${escHtml(formatINR(Math.abs(roundOff)))}</span></div>` : ""}
        <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:800;margin-top:4px;border-top:1px solid #222;padding-top:4px;">
          <span>NET PAYABLE</span>
          <span>${escHtml(formatINR(total))}</span>
        </div>
        ${creditApplied > 0 ? `<div style="display:flex;justify-content:space-between;font-size:11px;margin-top:2px;"><span>Store Credit (${escHtml(sale?.creditVoucherCode || "Voucher")})</span><span>-${escHtml(formatINR(creditApplied))}</span></div>` : ""}
        ${
          sale
            ? `<div style="display:flex;justify-content:space-between;font-size:11px;margin-top:2px;"><span>Collected (${escHtml(paymentMethod)})</span><span>${escHtml(formatINR(moneyCollected))}</span></div>`
            : ""
        }
        ${
          sale?.paymentMethod === "Split" && sale.splitBreakdown
            ? `<div style="font-size:9.5px;color:#555;text-align:right;">Cash ${escHtml(formatINR(sale.splitBreakdown.cash))} · UPI ${escHtml(formatINR(sale.splitBreakdown.upi))} · Card ${escHtml(formatINR(sale.splitBreakdown.card))}</div>`
            : ""
        }
        ${
          sale?.changeDue && sale.changeDue > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:11px;"><span>Change Returned</span><span>${escHtml(formatINR(sale.changeDue))}</span></div>`
            : ""
        }
      </div>

      <div style="text-align:center;margin-top:10px;padding-top:8px;border-top:1px dashed #222;">
        ${renderBarcodeSvgString(docNumber, { barHeight: 28, moduleWidth: 1.2, fontSize: 9 })}
        <div style="font-size:10px;margin-top:6px;color:#444;">Thank you for shopping at ${escHtml(settings.brandName)}!</div>
        <div style="font-size:9px;color:#666;">Exchange within 7 days with tags &amp; original bill.</div>
      </div>
    </div>
  `;
}

export function buildA4InvoiceHtml({
  order,
  posSale,
  settings,
}: {
  order?: Order | null;
  posSale?: POSSale | null;
  settings: StoreSettings;
}): string {
  const docNumber = order?.orderNumber || posSale?.invoiceNumber || "INV-000";
  const createdAt = order?.createdAt || posSale?.createdAt || new Date().toISOString();
  const customerName = order?.customerName || posSale?.customerName || "Walk-in Customer";
  const customerPhone = order?.customerPhone || posSale?.customerPhone || "";
  const customerGstin = normalizeGstin(posSale?.customerGstin || order?.customerGstin);
  const sellerStateCode = extractGstinStateCode(settings.gstin) || "08";
  const buyerStateCode = customerGstin ? extractGstinStateCode(customerGstin) : undefined;
  const isInterState = Boolean(buyerStateCode && buyerStateCode !== sellerStateCode);
  const address = order?.shippingAddress || "Boutique Counter Purchase";
  const paymentMethod = order?.paymentMethod || posSale?.paymentMethod || "Cash";
  const items = order?.items || posSale?.items || [];

  const subtotal = order?.subtotal ?? posSale?.subtotal ?? 0;
  const discountAmount = order?.discountAmount ?? posSale?.discountAmount ?? 0;
  const shippingFee = order?.shippingFee ?? 0;
  const codFee = order?.codFee ?? 0;
  const creditApplied = posSale?.creditApplied ?? 0;
  const roundOff = posSale?.roundOff ?? 0;
  const total = order?.total ?? posSale?.total ?? 0;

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
  const totalTaxable = posSale?.taxableSubtotal ?? proRata.taxableSubtotal;
  const totalGst = posSale?.gstTotal ?? order?.gstTotal ?? proRata.gstTotal;

  const itemRows = items
    .map((item, idx) => {
      const lineBreak = proRata.lines[idx];
      const grossLine = round2(item.unitPrice * item.quantity);
      const netLine = lineBreak ? lineBreak.netLineTotal : grossLine;
      const taxableAmt = lineBreak ? lineBreak.taxableAmount : grossLine;
      const gstAmt = lineBreak ? lineBreak.gstAmount : 0;
      const gstRate = lineBreak ? lineBreak.gstRate : item.gstRate ?? 5;
      const variant = [item.size, item.color].filter(Boolean).join(" / ");
      return `<tr>
        <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-align:center;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e5e4;">
          <div style="font-weight:600;">${escHtml(item.name)}</div>
          <div style="font-size:11px;color:#666;">SKU: ${escHtml(item.sku)}${variant ? ` · ${escHtml(variant)}` : ""}</div>
        </td>
        <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-align:center;">${item.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-align:right;">${escHtml(formatINR(item.unitPrice))}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-align:right;font-weight:600;">${
          netLine < grossLine
            ? `<span style="text-decoration:line-through;color:#888;font-weight:400;margin-right:4px;font-size:10px;">${escHtml(formatINR(grossLine))}</span>`
            : ""
        }${escHtml(formatINR(netLine))}</td>
      </tr>`;
    })
    .join("");

  return `
    <div style="max-width:190mm;margin:0 auto;padding:10mm;font-size:12px;color:#1f161a;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #8B2020;padding-bottom:14px;margin-bottom:16px;">
        <div>
          <div style="font-size:24px;font-weight:700;color:#8B2020;">${escHtml(settings.brandName)}</div>
          <div style="font-size:12px;color:#6E565F;margin-top:2px;">${escHtml(settings.tagline)}</div>
          <div style="font-size:11px;color:#444;margin-top:6px;">${escHtml(settings.storeAddress)}</div>
          <div style="font-size:11px;color:#444;">Phone: ${escHtml(settings.contactPhone)} | Email: ${escHtml(settings.contactEmail)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:18px;font-weight:700;letter-spacing:1px;">BOUTIQUE INVOICE</div>
          <div style="font-size:12px;margin-top:4px;">Invoice #: <strong>${escHtml(docNumber)}</strong></div>
          <div style="font-size:11px;color:#555;">Date: ${escHtml(formatISTDateTime(createdAt))}</div>
          <div style="margin-top:8px;">${renderBarcodeSvgString(docNumber, { barHeight: 28, moduleWidth: 1.1, fontSize: 9 })}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:20px;margin-bottom:18px;background:#FAF8F5;padding:12px;border:1px solid #EAE4DC;border-radius:8px;">
        <div>
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#6E565F;font-weight:700;">Billed To</div>
          <div style="font-size:14px;font-weight:700;margin-top:4px;">${escHtml(customerName)}</div>
          ${customerPhone ? `<div style="font-size:12px;color:#444;">${escHtml(customerPhone)}</div>` : ""}
          <div style="font-size:11px;color:#555;margin-top:2px;">${escHtml(address)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#6E565F;font-weight:700;">Payment &amp; Channel</div>
          <div style="font-size:13px;font-weight:600;margin-top:4px;">${escHtml(order ? `${order.channel} Order` : "Boutique POS")}</div>
          <div style="font-size:12px;color:#444;">Mode: ${escHtml(paymentMethod)}</div>
          ${order?.shiprocket?.awb ? `<div style="font-size:11px;color:#444;">AWB: ${escHtml(order.shiprocket.awb)}</div>` : ""}
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <thead>
          <tr style="background:#8B2020;color:#fff;font-size:11px;">
            <th style="padding:8px;text-align:center;">#</th>
            <th style="padding:8px;text-align:left;">Item &amp; Description</th>
            <th style="padding:8px;text-align:center;">Qty</th>
            <th style="padding:8px;text-align:right;">Rate</th>
            <th style="padding:8px;text-align:right;">Net Total</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>

      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:24px;">
        <div style="max-width:55%;font-size:11px;color:#555;line-height:1.5;">
          <div style="font-weight:700;color:#2C1E24;margin-bottom:4px;">Terms &amp; Boutique Declaration</div>
          <div>• Exchanges accepted within 7 days with original tags &amp; invoice.</div>
          <div>• Handloom &amp; zardozi garments require dry-clean care only.</div>
        </div>

        <div style="min-width:250px;border:1px solid #EAE4DC;border-radius:8px;padding:12px;background:#FAF8F5;">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Items Subtotal</span><span>${escHtml(formatINR(subtotal))}</span></div>
          ${discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;color:#15803d;"><span>Discount</span><span>-${escHtml(formatINR(discountAmount))}</span></div>` : ""}
          ${roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:11px;color:#555;"><span>Round-Off</span><span>${roundOff > 0 ? "+" : "-"}${escHtml(formatINR(Math.abs(roundOff)))}</span></div>` : ""}
          ${shippingFee > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Shipping</span><span>${escHtml(formatINR(shippingFee))}</span></div>` : ""}
          ${codFee > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>COD Handling</span><span>${escHtml(formatINR(codFee))}</span></div>` : ""}
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;border-top:2px solid #8B2020;padding-top:8px;margin-top:6px;">
            <span>Grand Total</span>
            <span>${escHtml(formatINR(total))}</span>
          </div>
          ${creditApplied > 0 ? `<div style="display:flex;justify-content:space-between;margin-top:4px;color:#8B2020;"><span>Store Credit (${escHtml(posSale?.creditVoucherCode || "Voucher")})</span><span>-${escHtml(formatINR(creditApplied))}</span></div>` : ""}
          ${posSale ? `<div style="display:flex;justify-content:space-between;margin-top:4px;font-size:11px;color:#444;"><span>Paid at Counter</span><strong>${escHtml(formatINR(posSale.moneyCollected))}</strong></div>` : ""}
        </div>
      </div>
    </div>
  `;
}

export function buildPosReturnReceiptHtml({
  posReturn,
  settings,
}: {
  posReturn: POSReturn;
  settings: StoreSettings;
}): string {
  const itemRows = posReturn.items
    .map((item) => {
      const variant = [item.size, item.color].filter(Boolean).join("/");
      return `<div style="margin-bottom:6px;border-bottom:1px dashed #e5e5e5;padding-bottom:4px;">
        <div style="display:flex;justify-content:space-between;font-weight:600;font-size:11px;">
          <span>${escHtml(item.name)}</span>
          <span>${escHtml(formatINR(item.lineRefund))}</span>
        </div>
        <div style="font-size:10px;color:#555;">${item.quantity} × ${escHtml(formatINR(item.unitPaidPrice))} (${escHtml(item.sku)})${variant ? ` · ${escHtml(variant)}` : ""}</div>
      </div>`;
    })
    .join("");

  return `
    <div style="width:74mm;margin:0 auto;padding:4px 2px;font-size:11px;line-height:1.4;color:#111;">
      <div style="text-align:center;border-bottom:1px dashed #222;padding-bottom:8px;margin-bottom:8px;">
        <div style="font-size:15px;font-weight:800;">${escHtml(settings.brandName)}</div>
        <div style="font-size:11px;font-weight:700;margin-top:2px;">POS RETURN &amp; CREDIT SLIP</div>
        <div style="font-size:10px;color:#444;">${escHtml(settings.storeAddress)}</div>
      </div>
      <div style="font-size:10px;margin-bottom:8px;border-bottom:1px dashed #222;padding-bottom:6px;">
        <div style="display:flex;justify-content:space-between;"><span>Return #:</span><strong>${escHtml(posReturn.returnNumber)}</strong></div>
        <div style="display:flex;justify-content:space-between;"><span>Orig. Invoice:</span><span>${escHtml(posReturn.invoiceNumber)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Date (IST):</span><span>${escHtml(formatISTDateTime(posReturn.createdAt))}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Customer:</span><span>${escHtml(posReturn.customerName)}</span></div>
        ${posReturn.customerPhone ? `<div style="display:flex;justify-content:space-between;"><span>Phone:</span><span>${escHtml(posReturn.customerPhone)}</span></div>` : ""}
        <div style="display:flex;justify-content:space-between;"><span>Reason:</span><span>${escHtml(posReturn.reason)}</span></div>
      </div>
      <div>${itemRows}</div>
      <div style="border-top:1px solid #222;padding-top:6px;margin-top:6px;">
        <div style="display:flex;justify-content:space-between;font-weight:800;font-size:13px;">
          <span>TOTAL REFUND</span>
          <span>${escHtml(formatINR(posReturn.totalRefund))}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:2px;">
          <span>Mode:</span><span>${escHtml(posReturn.refundMethod)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:10px;margin-top:2px;color:#555;">
          <span>Restocked:</span><span>${posReturn.restockItems ? "Yes" : "No"}</span>
        </div>
      </div>
      ${
        posReturn.voucherCode
          ? `<div style="margin-top:10px;padding:8px;border:1.5px dashed #111;text-align:center;border-radius:6px;">
              <div style="font-size:10px;font-weight:700;">STORE CREDIT VOUCHER</div>
              <div style="font-size:14px;font-weight:800;letter-spacing:1px;margin:4px 0;">${escHtml(posReturn.voucherCode)}</div>
              ${renderBarcodeSvgString(posReturn.voucherCode, { barHeight: 28, moduleWidth: 1.1, fontSize: 9 })}
            </div>`
          : ""
      }
    </div>
  `;
}

export interface BarcodeLabelPrintItem {
  name: string;
  sku: string;
  barcode: string;
  price: number;
  mrp: number;
  brand?: string;
  category?: string;
  variantLabel?: string;
  quantity: number;
}

export function buildBarcodeLabelsHtml({
  items,
  preset = "50x25",
  customWidthMm = 50,
  customHeightMm = 30,
  showPrice = true,
  showMrp = true,
  showSku = true,
  showBrand = true,
  showCategory = false,
  showDiscountPct = false,
  barcodeOnly = false,
  rotationDeg = 0,
}: {
  items: BarcodeLabelPrintItem[];
  preset?: "50x25" | "50x30" | "38x25" | "a4-24" | "custom";
  customWidthMm?: number;
  customHeightMm?: number;
  showPrice?: boolean;
  showMrp?: boolean;
  showSku?: boolean;
  showBrand?: boolean;
  showCategory?: boolean;
  showDiscountPct?: boolean;
  barcodeOnly?: boolean;
  rotationDeg?: 0 | 90 | 180 | 270;
}): string {
  const expanded: BarcodeLabelPrintItem[] = [];
  for (const item of items) {
    const count = Math.max(1, Math.min(200, Math.floor(item.quantity || 1)));
    for (let i = 0; i < count; i++) expanded.push(item);
  }

  const isSheet = preset === "a4-24";
  const baseW =
    preset === "custom"
      ? Math.max(20, Math.min(210, Number(customWidthMm) || 50))
      : preset === "38x25"
        ? 38
        : preset === "a4-24"
          ? 63
          : 50;
  const baseH =
    preset === "custom"
      ? Math.max(15, Math.min(297, Number(customHeightMm) || 30))
      : preset === "50x30"
        ? 30
        : preset === "a4-24"
          ? 33
          : 25;
  const isSideways = !isSheet && (rotationDeg === 90 || rotationDeg === 270);
  const w = `${baseW}mm`;
  const h = `${baseH}mm`;
  const pageW = `${isSideways ? baseH : baseW}mm`;
  const pageH = `${isSideways ? baseW : baseH}mm`;

  const cards = expanded
    .map((item) => {
      const barcodeSvg = renderBarcodeSvgString(item.barcode || item.sku, {
        barHeight: barcodeOnly ? 28 : preset === "a4-24" ? 26 : 20,
        moduleWidth: preset === "38x25" ? 0.9 : 1.05,
        fontSize: 8,
        fullWidth: true,
      });
      const discountPct =
        item.mrp > item.price && item.mrp > 0
          ? Math.round(((item.mrp - item.price) / item.mrp) * 100)
          : 0;
      const rotateStyle =
        rotationDeg === 0
          ? ""
          : `transform:rotate(${rotationDeg}deg);transform-origin:center center;`;

      const innerCard = barcodeOnly
        ? `<div class="label-card sticker" style="width:${w};height:${h};padding:1.5mm 2mm;border:${isSheet ? "1px dashed #d6d3d1" : "none"};display:flex;align-items:center;justify-content:center;overflow:hidden;${rotateStyle}">
            <div style="width:100%;">${barcodeSvg}</div>
          </div>`
        : `<div class="label-card sticker" style="width:${w};height:${h};padding:1.5mm 2mm;border:${isSheet ? "1px dashed #d6d3d1" : "none"};display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;${rotateStyle}">
            <div>
              ${showBrand ? `<div style="font-size:6.5pt;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#8B2020;">${escHtml(item.brand || "TEENA COLLECTION")}</div>` : ""}
              <div style="font-size:7pt;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(item.name)}${item.variantLabel ? ` (${escHtml(item.variantLabel)})` : ""}</div>
              ${showCategory && item.category ? `<div style="font-size:5.5pt;color:#666;">${escHtml(item.category)}</div>` : ""}
            </div>
            <div style="margin:0.5mm 0;">${barcodeSvg}</div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:6.5pt;gap:3px;">
              ${showSku ? `<span style="color:#444;font-family:monospace;">${escHtml(item.sku)}</span>` : "<span></span>"}
              ${
                showPrice
                  ? `<span style="font-weight:800;white-space:nowrap;">${escHtml(formatINR(item.price))}${
                      showMrp && item.mrp > item.price
                        ? ` <span class="mrp" style="text-decoration:line-through;color:#777;font-weight:400;">${escHtml(formatINR(item.mrp))}</span>`
                        : ""
                    }${
                      showDiscountPct && discountPct > 0
                        ? ` <span style="font-size:5.5pt;font-weight:800;color:#8B2020;">(${discountPct}% OFF)</span>`
                        : ""
                    }</span>`
                  : ""
              }
            </div>
          </div>`;

      if (isSheet) {
        return `<div style="page-break-inside:avoid;">${innerCard}</div>`;
      }
      return `<div style="width:${pageW};height:${pageH};display:flex;align-items:center;justify-content:center;overflow:hidden;page-break-inside:avoid;page-break-after:always;">${innerCard}</div>`;
    })
    .join("");

  if (isSheet) {
    return `<div style="display:grid;grid-template-columns:repeat(3,63mm);gap:2mm;justify-content:center;padding:4mm;">${cards}</div>`;
  }
  return `<div>${cards}</div>`;
}

export async function printOrderShippingLabels(
  orders: Order[],
  storeSettings: StoreSettings,
): Promise<boolean> {
  if (!orders || orders.length === 0) return false;

  const labelsHtml = orders
    .map((order, idx) => {
      const awb = order.shiprocket?.awb || order.orderNumber;
      const courier = order.shiprocket?.courier || "Teena Express Courier";
      const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
      const isCod = order.paymentMethod === "COD" || order.paymentStatus === "unpaid";

      return `<div style="width:96mm;min-height:142mm;border:2px solid #111;padding:4mm;margin:0 auto;display:flex;flex-direction:column;justify-content:space-between;${idx < orders.length - 1 ? "page-break-after:always;" : ""}">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #111;padding-bottom:3mm;margin-bottom:3mm;">
            <div>
              <div style="font-size:15px;font-weight:800;">${escHtml(storeSettings.brandName)}</div>
              <div style="font-size:10px;color:#444;">${escHtml(courier)}</div>
            </div>
            <div style="padding:3px 8px;border:1.5px solid #111;font-weight:800;font-size:12px;">
              ${isCod ? `COD ${escHtml(formatINR(order.total))}` : "PREPAID"}
            </div>
          </div>

          <div style="text-align:center;margin:3mm 0;">
            ${renderBarcodeSvgString(awb, { barHeight: 40, moduleWidth: 1.35, fontSize: 10 })}
          </div>

          <div style="border:1px solid #444;padding:3mm;border-radius:4px;margin-bottom:3mm;">
            <div style="font-size:9px;text-transform:uppercase;font-weight:700;color:#555;">Deliver To:</div>
            <div style="font-size:13px;font-weight:800;margin-top:2px;">${escHtml(order.customerName)}</div>
            <div style="font-size:11px;margin-top:2px;">${escHtml(order.shippingAddress)}</div>
            <div style="font-size:11px;font-weight:700;margin-top:3px;">Ph: ${escHtml(order.customerPhone)}</div>
          </div>

          <div style="font-size:10px;border-top:1px dashed #666;padding-top:2mm;">
            <div style="display:flex;justify-content:space-between;"><span>Order #:</span><strong>${escHtml(order.orderNumber)}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Items (${totalQty}):</span><span>${escHtml(order.items.map((i) => `${i.sku}×${i.quantity}`).join(", "))}</span></div>
            <div style="display:flex;justify-content:space-between;"><span>Date:</span><span>${escHtml(formatISTDateTime(order.createdAt))}</span></div>
          </div>
        </div>

        <div style="border-top:1.5px solid #111;padding-top:2mm;font-size:9px;color:#333;">
          <strong>Return / Dispatch From:</strong> ${escHtml(storeSettings.brandName)}, ${escHtml(storeSettings.storeAddress)} · ${escHtml(storeSettings.contactPhone)}
        </div>
      </div>`;
    })
    .join("");

  return printHtmlDocument(labelsHtml, {
    pageSize: "label-4x6",
    title: `Shipping Labels (${orders.length})`,
  });
}

export async function printDispatchManifest(
  orders: Order[],
  storeSettings: StoreSettings,
): Promise<boolean> {
  if (!orders || orders.length === 0) return false;

  const rowsHtml = orders
    .map((o, idx) => {
      const qty = o.items.reduce((s, i) => s + i.quantity, 0);
      return `<tr>
        <td style="padding:7px;border:1px solid #d6d3d1;text-align:center;">${idx + 1}</td>
        <td style="padding:7px;border:1px solid #d6d3d1;font-weight:700;">${escHtml(o.orderNumber)}</td>
        <td style="padding:7px;border:1px solid #d6d3d1;font-family:monospace;">${escHtml(o.shiprocket?.awb || "PENDING")}</td>
        <td style="padding:7px;border:1px solid #d6d3d1;">${escHtml(o.shiprocket?.courier || "Standard")}</td>
        <td style="padding:7px;border:1px solid #d6d3d1;">${escHtml(o.customerName)}<br/><span style="font-size:10px;color:#555;">${escHtml(o.customerPhone)}</span></td>
        <td style="padding:7px;border:1px solid #d6d3d1;text-align:center;">${qty}</td>
        <td style="padding:7px;border:1px solid #d6d3d1;text-align:right;">${o.paymentMethod === "COD" ? `COD ${escHtml(formatINR(o.total))}` : "Prepaid"}</td>
      </tr>`;
    })
    .join("");

  const html = `
    <div style="padding:8mm;font-size:11px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #8B2020;padding-bottom:8px;margin-bottom:12px;">
        <div>
          <div style="font-size:20px;font-weight:800;color:#8B2020;">${escHtml(storeSettings.brandName)} — DISPATCH MANIFEST</div>
          <div style="font-size:11px;color:#555;">${escHtml(storeSettings.storeAddress)} · Pickup: ${escHtml(storeSettings.shiprocketPickupLocation)}</div>
        </div>
        <div style="text-align:right;">
          <div>Generated: ${escHtml(formatISTDateTime(new Date()))}</div>
          <div><strong>Total Shipments: ${orders.length}</strong></div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
        <thead>
          <tr style="background:#FAF8F5;">
            <th style="padding:7px;border:1px solid #d6d3d1;">#</th>
            <th style="padding:7px;border:1px solid #d6d3d1;text-align:left;">Order #</th>
            <th style="padding:7px;border:1px solid #d6d3d1;text-align:left;">AWB</th>
            <th style="padding:7px;border:1px solid #d6d3d1;text-align:left;">Courier</th>
            <th style="padding:7px;border:1px solid #d6d3d1;text-align:left;">Customer</th>
            <th style="padding:7px;border:1px solid #d6d3d1;">Pcs</th>
            <th style="padding:7px;border:1px solid #d6d3d1;text-align:right;">Payment</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="display:flex;justify-content:space-between;margin-top:32px;font-size:11px;">
        <div>Boutique Dispatcher Signature: _______________________</div>
        <div>Courier Rider Name &amp; Signature: _______________________</div>
      </div>
    </div>
  `;

  return printHtmlDocument(html, {
    pageSize: "a4",
    title: "Teena Collection Dispatch Manifest",
  });
}
