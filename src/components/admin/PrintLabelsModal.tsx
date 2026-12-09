"use client";

import React from "react";
import { Tag } from "lucide-react";
import { Modal } from "@/components/admin/ui/Overlays";
import { LabelPrintEngine } from "@/components/admin/LabelPrintEngine";

export interface PrintLabelsModalProps {
  open: boolean;
  initialProductIds?: string[];
  onClose: () => void;
}

export function PrintLabelsModal({
  open,
  initialProductIds,
  onClose,
}: PrintLabelsModalProps) {
  if (!open) return null;

  const key = (initialProductIds || []).join(",") || "all";

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      zIndexClass="z-[190]"
      title={
        <span className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/12 border border-primary/25 text-primary">
            <Tag className="size-3.5" />
          </span>
          <span>Print Garment Barcode Labels</span>
        </span>
      }
      subtitle="Configure sticker dimensions, Code128-B barcodes, and print quantities"
    >
      <LabelPrintEngine
        key={key}
        initialProductIds={initialProductIds}
        compact
      />
    </Modal>
  );
}
