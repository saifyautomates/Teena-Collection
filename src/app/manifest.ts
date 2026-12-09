import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Teena Collection",
    short_name: "Teena",
    description: "Teena Collection — Designer Suits, Handloom Sarees & In-Store POS",
    start_url: "/",
    display: "standalone",
    background_color: "#FCF9F5",
    theme_color: "#8B2020",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "any",
        type: "image/x-icon",
      },
    ],
  };
}
