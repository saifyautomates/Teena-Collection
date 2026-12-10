import type { Metadata } from "next";
import { Caveat, Cormorant_Garamond, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-cormorant",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const caveat = Caveat({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-script",
  display: "swap",
});

function resolveSiteUrl(): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");
  try {
    return new URL(raw);
  } catch {
    return new URL("http://localhost:3000");
  }
}

const siteUrl = resolveSiteUrl();

export const metadata: Metadata = {
  metadataBase: siteUrl,
  icons: {
    icon: "/icon.png",
    shortcut: "/icon.png",
    apple: "/icon.png",
  },
  title: {
    default: "Teena Collection | Designer Suits & Handloom Sarees",
    template: "%s | Teena Collection",
  },
  description:
    "Modern & vibrant ethnic wear boutique. Discover curated designer suits, handloom sarees, and festive ensembles at Teena Collection.",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "Teena Collection",
    title: "Teena Collection | Designer Suits & Handloom Sarees",
    description:
      "Modern & vibrant ethnic wear boutique. Discover curated designer suits, handloom sarees, and festive ensembles at Teena Collection.",
  },
  twitter: {
    card: "summary",
    title: "Teena Collection | Designer Suits & Handloom Sarees",
    description:
      "Modern & vibrant ethnic wear boutique. Discover curated designer suits, handloom sarees, and festive ensembles at Teena Collection.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${cormorant.variable} ${jakarta.variable} ${caveat.variable} scroll-smooth`}>
      <body className="bg-[#FCF9F5] text-[#2C1E24] font-sans antialiased selection:bg-[#F3D5CE] selection:text-[#2C1E24]">
        {children}
      </body>
    </html>
  );
}
