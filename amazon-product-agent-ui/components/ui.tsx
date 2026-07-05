"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function Card({
  children,
  className,
  delay = 0,
  id,
  onClick
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  id?: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}) {
  return (
    <motion.div
      id={id}
      onClick={onClick}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay, ease: "easeOut" }}
      whileHover={{ y: -4 }}
      className={cn("glass rounded-lg", className)}
    >
      {children}
    </motion.div>
  );
}

export function Button({
  children,
  className,
  variant = "primary",
  onClick,
  disabled,
  type = "button"
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  const variants = {
    primary:
      "relative overflow-hidden bg-gradient-to-r from-cyanx via-violetx to-orangex text-white shadow-glow before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent hover:before:animate-shimmer",
    secondary: "border border-cyanx/30 bg-cyanx/10 text-cyan-100 hover:bg-cyanx/[0.16]",
    ghost: "border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10",
    danger: "border border-red-400/30 bg-red-500/10 text-red-100 hover:bg-red-500/[0.18]"
  };
  return (
    <motion.button
      whileHover={{ scale: 1.025 }}
      whileTap={{ scale: 0.98 }}
      className={cn(
        "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        className
      )}
      onClick={onClick}
      disabled={disabled}
      type={type}
    >
      {children}
    </motion.button>
  );
}

export function Badge({
  children,
  tone = "cyan",
  className
}: {
  children: React.ReactNode;
  tone?: "cyan" | "violet" | "orange" | "green" | "red" | "slate";
  className?: string;
}) {
  const tones = {
    cyan: "border-cyan-300/25 bg-cyan-300/10 text-cyan-100",
    violet: "border-violet-300/25 bg-violet-300/10 text-violet-100",
    orange: "border-orange-300/25 bg-orange-300/10 text-orange-100",
    green: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
    red: "border-red-300/25 bg-red-300/10 text-red-100",
    slate: "border-slate-300/15 bg-slate-300/[0.08] text-slate-200"
  };
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

export function Field(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        "focus-glow h-11 w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 text-sm text-white placeholder:text-slate-500 transition",
        props.className
      )}
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        "focus-glow h-11 rounded-lg border border-white/10 bg-slate-950/80 px-3 text-sm text-white transition",
        props.className
      )}
    />
  );
}
