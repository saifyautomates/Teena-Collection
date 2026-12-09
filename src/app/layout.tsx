import type { Metadata } from "next";
import { Cormorant_Garamond, Plus_Jakarta_Sans } from "next/font/google";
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

export const metadata: Metadata = {
  title: "Teena Collection | Designer Suits & Handloom Sarees",
  description:
    "Modern & vibrant ethnic wear boutique. Discover curated designer suits, handloom sarees, and festive ensembles at Teena Collection.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${cormorant.variable} ${jakarta.variable} scroll-smooth`}>
      <body className="bg-[#FCF9F5] text-[#2C1E24] font-sans antialiased selection:bg-[#F3D5CE] selection:text-[#2C1E24]">
        {children}
      </body>
    </html>
  );
}
