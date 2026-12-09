import React from "react";
import { AdminProviders } from "@/components/admin/AdminWorkspace";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AdminProviders>{children}</AdminProviders>;
}
