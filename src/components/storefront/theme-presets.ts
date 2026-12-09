import type React from "react";
import type { HomepageSection, Product } from "@/lib/types";
import { toEpochMs } from "@/lib/date-utils";

export type ThemePresetId =
  | "DEFAULT"
  | "SOFT_CREAM"
  | "BLUSH"
  | "PASTEL"
  | "MINT"
  | "LAVENDER"
  | "FESTIVE"
  | "DARK_FESTIVE"
  | "SALE"
  | "PREMIUM"
  | "MINIMAL";

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  isDark?: boolean;
  bgColor: string;
  bgGradient?: string;
  headingColor: string;
  textColor: string;
  accentColor: string;
  borderColor: string;
  ctaBg: string;
  ctaText: string;
  badgeBg: string;
  badgeTextColor: string;
  defaultCardStyle: HomepageSection["cardStyle"];
  defaultPattern: HomepageSection["patternOverlay"];
}

export const THEME_PRESETS: Record<ThemePresetId, ThemePresetDefinition> = {
  DEFAULT: {
    id: "DEFAULT",
    name: "Classic Teena Ivory",
    description: "Warm boutique ivory with deep burgundy accents",
    bgColor: "#FAF8F5",
    headingColor: "#2C1E24",
    textColor: "#6E565F",
    accentColor: "#8B2020",
    borderColor: "#EAE4DC",
    ctaBg: "#8B2020",
    ctaText: "#FFFFFF",
    badgeBg: "#F7E8E4",
    badgeTextColor: "#8B2020",
    defaultCardStyle: "editorial",
    defaultPattern: "none",
  },
  SOFT_CREAM: {
    id: "SOFT_CREAM",
    name: "Warm Almond Cream",
    description: "Gentle organic linen warmth for Chanderi & Mulmul",
    bgColor: "#FDFBF7",
    headingColor: "#451A03",
    textColor: "#78350F",
    accentColor: "#C49B54",
    borderColor: "#F3E6CA",
    ctaBg: "#78350F",
    ctaText: "#FFFFFF",
    badgeBg: "#FEF3C7",
    badgeTextColor: "#92400E",
    defaultCardStyle: "editorial",
    defaultPattern: "dots",
  },
  BLUSH: {
    id: "BLUSH",
    name: "Pastel Rose Blush",
    description: "Soft rose garden palette for designer suits",
    bgColor: "#FFF6F5",
    bgGradient: "linear-gradient(135deg, #FFF6F5 0%, #FCEAE8 100%)",
    headingColor: "#6D1B28",
    textColor: "#8F4A3E",
    accentColor: "#9D4E4E",
    borderColor: "#F5D0CE",
    ctaBg: "#9D4E4E",
    ctaText: "#FFFFFF",
    badgeBg: "#FFE4E6",
    badgeTextColor: "#881337",
    defaultCardStyle: "elevated",
    defaultPattern: "woven",
  },
  PASTEL: {
    id: "PASTEL",
    name: "Airy Pastel Cloud",
    description: "Soft lilac and peach gradient for summer edits",
    bgColor: "#FAF5FF",
    bgGradient: "linear-gradient(135deg, #FAF5FF 0%, #FFF7ED 100%)",
    headingColor: "#4C1D95",
    textColor: "#6B21A8",
    accentColor: "#9D4E4E",
    borderColor: "#E9D5FF",
    ctaBg: "#6B21A8",
    ctaText: "#FFFFFF",
    badgeBg: "#F3E8FF",
    badgeTextColor: "#6B21A8",
    defaultCardStyle: "editorial",
    defaultPattern: "dots",
  },
  MINT: {
    id: "MINT",
    name: "Mint & Sage Handloom",
    description: "Fresh eucalyptus botanical tones for organza weaves",
    bgColor: "#F2F8F4",
    headingColor: "#1B4332",
    textColor: "#2E5A44",
    accentColor: "#2D6A4F",
    borderColor: "#CBE3D4",
    ctaBg: "#2E5A44",
    ctaText: "#FFFFFF",
    badgeBg: "#DCFCE7",
    badgeTextColor: "#166534",
    defaultCardStyle: "editorial",
    defaultPattern: "jaali",
  },
  LAVENDER: {
    id: "LAVENDER",
    name: "Royal Lilac Edit",
    description: "Graceful lavender tones for bridal & sangeet wear",
    bgColor: "#F6F1F8",
    headingColor: "#3B0764",
    textColor: "#6B3B73",
    accentColor: "#7C3AED",
    borderColor: "#E2D2EA",
    ctaBg: "#6B3B73",
    ctaText: "#FFFFFF",
    badgeBg: "#EDE9FE",
    badgeTextColor: "#581C87",
    defaultCardStyle: "bordered",
    defaultPattern: "dots",
  },
  FESTIVE: {
    id: "FESTIVE",
    name: "Royal Festive Gold",
    description: "Luminous golden celebration for Diwali & weddings",
    bgColor: "#FFFBEB",
    bgGradient: "linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 50%, #FFFBEB 100%)",
    headingColor: "#78350F",
    textColor: "#92400E",
    accentColor: "#B45309",
    borderColor: "#FCD34D",
    ctaBg: "#B45309",
    ctaText: "#FFFFFF",
    badgeBg: "#FDE68A",
    badgeTextColor: "#78350F",
    defaultCardStyle: "elevated",
    defaultPattern: "jaali",
  },
  DARK_FESTIVE: {
    id: "DARK_FESTIVE",
    name: "Midnight Velvet Gala",
    description: "Deep maroon-plum backdrop with warm antique gold highlights",
    isDark: true,
    bgColor: "#2C1E24",
    bgGradient: "linear-gradient(135deg, #2C1E24 0%, #43232D 100%)",
    headingColor: "#FCF9F5",
    textColor: "#E6D8D3",
    accentColor: "#C49B54",
    borderColor: "rgba(196, 155, 84, 0.3)",
    ctaBg: "#C49B54",
    ctaText: "#2C1E24",
    badgeBg: "rgba(196, 155, 84, 0.22)",
    badgeTextColor: "#FDE68A",
    defaultCardStyle: "elevated",
    defaultPattern: "jaali",
  },
  SALE: {
    id: "SALE",
    name: "Festive Crimson Sale",
    description: "High-visibility crimson theme for seasonal offers",
    bgColor: "#FEF2F2",
    headingColor: "#8B2020",
    textColor: "#991B1B",
    accentColor: "#DC2626",
    borderColor: "#FECACA",
    ctaBg: "#8B2020",
    ctaText: "#FFFFFF",
    badgeBg: "#FEE2E2",
    badgeTextColor: "#991B1B",
    defaultCardStyle: "bordered",
    defaultPattern: "dots",
  },
  PREMIUM: {
    id: "PREMIUM",
    name: "Editorial Champagne",
    description: "Quiet luxury aesthetic for Banarasi silk & heirlooms",
    bgColor: "#FBF8F3",
    headingColor: "#2C1E24",
    textColor: "#5C4750",
    accentColor: "#C49B54",
    borderColor: "#E7DFD3",
    ctaBg: "#2C1E24",
    ctaText: "#FCF9F5",
    badgeBg: "#F5EDE0",
    badgeTextColor: "#78350F",
    defaultCardStyle: "elevated",
    defaultPattern: "woven",
  },
  MINIMAL: {
    id: "MINIMAL",
    name: "Studio Pure White",
    description: "Crisp gallery white focusing purely on garment details",
    bgColor: "#FFFFFF",
    headingColor: "#18181B",
    textColor: "#52525B",
    accentColor: "#8B2020",
    borderColor: "#E4E4E7",
    ctaBg: "#18181B",
    ctaText: "#FFFFFF",
    badgeBg: "#F4F4F5",
    badgeTextColor: "#18181B",
    defaultCardStyle: "minimal",
    defaultPattern: "none",
  },
};

export interface CampaignPreset {
  id: string;
  name: string;
  suggestedTitle: string;
  suggestedSubtitle: string;
  themePreset: ThemePresetId;
  cardStyle: HomepageSection["cardStyle"];
  patternOverlay: HomepageSection["patternOverlay"];
  ctaLabel: string;
}

export const CAMPAIGN_PRESETS: CampaignPreset[] = [
  {
    id: "diwali",
    name: "Diwali Festive",
    suggestedTitle: "Diwali & Festive Glow",
    suggestedSubtitle: "Luminous Banarasi weaves and hand-embroidered festive suits",
    themePreset: "FESTIVE",
    cardStyle: "elevated",
    patternOverlay: "jaali",
    ctaLabel: "Shop Festive Edit",
  },
  {
    id: "bridal",
    name: "Bridal Trousseau",
    suggestedTitle: "Bridal Trousseau Couture",
    suggestedSubtitle: "Heirloom zardozi lehengas and pure silk sarees for wedding celebrations",
    themePreset: "DARK_FESTIVE",
    cardStyle: "elevated",
    patternOverlay: "jaali",
    ctaLabel: "Book Bridal Trial",
  },
  {
    id: "handloom",
    name: "Handloom Heritage",
    suggestedTitle: "Artisan Handloom Sarees",
    suggestedSubtitle: "Featherlight organza and katan silks crafted by master weavers",
    themePreset: "MINT",
    cardStyle: "editorial",
    patternOverlay: "woven",
    ctaLabel: "Explore Sarees",
  },
  {
    id: "summer",
    name: "Summer Mulmul",
    suggestedTitle: "Summer Cotton & Mulmul",
    suggestedSubtitle: "Breathable Kota hand-block cotton prints for effortless everyday grace",
    themePreset: "SOFT_CREAM",
    cardStyle: "minimal",
    patternOverlay: "dots",
    ctaLabel: "Shop Daily Wear",
  },
  {
    id: "clearance",
    name: "End of Season Sale",
    suggestedTitle: "Boutique Privilege Sale",
    suggestedSubtitle: "Special festive savings on signature designer suits & dupattas",
    themePreset: "SALE",
    cardStyle: "bordered",
    patternOverlay: "dots",
    ctaLabel: "Grab Offers",
  },
];

export function isValidSafeColor(val?: string): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return (
    /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed) ||
    /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)$/i.test(trimmed) ||
    /^hsla?\(\s*\d+\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(?:,\s*[\d.]+\s*)?\)$/i.test(trimmed)
  );
}

export function getPatternSvgDataUrl(
  pattern: HomepageSection["patternOverlay"],
  accentColor: string,
): string | null {
  if (!pattern || pattern === "none") return null;
  const color = encodeURIComponent(accentColor || "#8B2020");
  switch (pattern) {
    case "dots":
      return `data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='12' cy='12' r='1.4' fill='${color}' fill-opacity='0.12'/%3E%3C/svg%3E`;
    case "woven":
      return `data:image/svg+xml,%3Csvg width='32' height='32' viewBox='0 0 32 32' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 16h32M16 0v32' stroke='${color}' stroke-opacity='0.07' stroke-width='1'/%3E%3C/svg%3E`;
    case "jaali":
      return `data:image/svg+xml,%3Csvg width='64' height='64' viewBox='0 0 64 64' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='${color}' stroke-opacity='0.09' stroke-width='1'%3E%3Ccircle cx='32' cy='32' r='12'/%3E%3Cpath d='M32 4 L60 32 L32 60 L4 32 Z'/%3E%3C/g%3E%3C/svg%3E`;
    default:
      return null;
  }
}

export function resolveSectionTheme(section: Partial<HomepageSection>) {
  const key = (section.themePreset && section.themePreset in THEME_PRESETS
    ? section.themePreset
    : "DEFAULT") as ThemePresetId;
  const preset = THEME_PRESETS[key];
  const bgColor = isValidSafeColor(section.customBgColor)
    ? section.customBgColor!
    : preset.bgColor;
  const textColor = isValidSafeColor(section.customTextColor)
    ? section.customTextColor!
    : preset.textColor;
  const headingColor = isValidSafeColor(section.customTextColor)
    ? section.customTextColor!
    : preset.headingColor;

  const containerStyle: React.CSSProperties = {
    backgroundColor: bgColor,
    ...(preset.bgGradient && !isValidSafeColor(section.customBgColor)
      ? { backgroundImage: preset.bgGradient }
      : {}),
    color: textColor,
    borderColor: preset.borderColor,
  };

  return {
    preset,
    isDark: Boolean(preset.isDark),
    bgColor,
    headingColor,
    textColor,
    accentColor: preset.accentColor,
    borderColor: preset.borderColor,
    ctaBg: preset.ctaBg,
    ctaText: preset.ctaText,
    badgeBg: preset.badgeBg,
    badgeTextColor: preset.badgeTextColor,
    cardStyle: section.cardStyle || preset.defaultCardStyle,
    patternOverlay: section.patternOverlay || preset.defaultPattern,
    containerStyle,
  };
}

export function isSectionScheduleActive(section: HomepageSection, nowMs = Date.now()): boolean {
  if (!section.isVisible) return false;
  if (section.startsAt) {
    const startMs = toEpochMs(section.startsAt);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (section.endsAt) {
    const endMs = toEpochMs(section.endsAt);
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function resolveSectionProducts(
  section: HomepageSection,
  products: Product[],
): Product[] {
  const active = products.filter(
    (p) => p.isActive && p.salesChannel === "ONLINE_AND_OFFLINE",
  );
  const limit = Math.max(1, Math.min(24, section.maxProducts || 4));

  switch (section.sourceType) {
    case "MANUAL": {
      const byId = new Map(active.map((p) => [p.id, p]));
      const ordered = (section.manualProductIds || [])
        .map((id) => byId.get(id))
        .filter((p): p is Product => Boolean(p));
      return ordered.slice(0, limit);
    }
    case "CATEGORY": {
      const cat = String(section.categoryId || "").toLowerCase();
      return active
        .filter(
          (p) =>
            p.categoryId.toLowerCase() === cat ||
            p.category.toLowerCase() === cat,
        )
        .slice(0, limit);
    }
    case "BESTSELLERS": {
      const featured = active.filter((p) => p.isFeatured);
      const rest = active.filter((p) => !p.isFeatured);
      return [...featured, ...rest].slice(0, limit);
    }
    case "NEW_ARRIVALS": {
      return [...active]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    }
    case "DISCOUNTED": {
      return active
        .filter((p) => p.mrp > p.price)
        .sort((a, b) => (b.mrp - b.price) / b.mrp - (a.mrp - a.price) / a.mrp)
        .slice(0, limit);
    }
    case "ALL":
    default:
      return active.slice(0, limit);
  }
}
