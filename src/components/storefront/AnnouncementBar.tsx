"use client";

import React from "react";
import Link from "next/link";
import { useStorefront } from "@/components/storefront/StorefrontContext";
import { sanitizeSafeHref } from "@/lib/url-safety";

export function AnnouncementBar() {
  const { data } = useStorefront();
  const marketing = data?.marketing;

  if (!marketing?.announcementEnabled || !marketing.announcementText?.trim()) {
    return null;
  }

  const rawHref = marketing.announcementLink?.trim() || "";
  const sanitizedHref = rawHref ? sanitizeSafeHref(rawHref, "") : "";
  const href =
    sanitizedHref.startsWith("#") ||
    (sanitizedHref.startsWith("/#") && sanitizedHref !== "/#visit")
      ? "/#visit"
      : sanitizedHref;
  const style: React.CSSProperties = {
    background: marketing.announcementBgColor || "#9D4E4E",
    color: marketing.announcementTextColor || "#FFFFFF",
  };

  if (href) {
    const isExternal = /^https?:\/\//i.test(href);
    if (isExternal) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          style={style}
          className="block text-[11px] sm:text-xs font-medium text-center py-2.5 px-4 hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
        >
          {marketing.announcementText}
        </a>
      );
    }
    return (
      <Link
        href={href}
        style={style}
        className="block text-[11px] sm:text-xs font-medium text-center py-2.5 px-4 hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
      >
        {marketing.announcementText}
      </Link>
    );
  }

  return (
    <div style={style} className="text-[11px] sm:text-xs font-medium text-center py-2 px-4">
      {marketing.announcementText}
    </div>
  );
}
