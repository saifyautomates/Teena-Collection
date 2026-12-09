import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "outline" | "destructive";
}

const variantClasses: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default: "bg-neutral-900 text-white",
  secondary: "bg-neutral-100 text-neutral-800",
  outline: "border border-neutral-200 text-neutral-700 bg-white/80 backdrop-blur-sm",
  destructive: "bg-red-500 text-white",
};

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium tracking-tight transition-colors",
        variantClasses[variant],
        className
      )}
      {...props}
    />
  );
}
