"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, BookOpen, Clock3, FileText, Settings, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui";

const nav = [
  { href: "/", label: "创建分析", icon: Sparkles },
  { href: "/history", label: "历史任务", icon: Clock3 },
  { href: "/report", label: "报告库", icon: BookOpen },
  { href: "/listing", label: "写 Listing", icon: FileText },
  { href: "/dashboard", label: "结果看板", icon: BarChart3 },
  { href: "/settings", label: "设置", icon: Settings }
];

export function TopNav() {
  const pathname = usePathname();
  const [label, setLabel] = useState("AI agent");
  useEffect(() => {
    const report = localStorage.getItem("apda:last-live-report");
    if (!report) return;
    try {
      const parsed = JSON.parse(report) as { used_ai?: boolean; ai_provider?: string; mock_data?: boolean };
      setLabel(parsed.used_ai ? `${parsed.ai_provider || "AI"} agent` : parsed.mock_data ? "Mock data" : "Live data");
    } catch {
      setLabel("AI agent");
    }
  }, [pathname]);
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-ink/72 backdrop-blur-2xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-gradient-to-br from-cyanx via-violetx to-orangex shadow-glow">
            <Sparkles className="h-5 w-5 text-white" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white sm:text-base">亚马逊产品开发智能体</span>
            <span className="hidden text-xs text-slate-400 sm:block">Amazon Product Development Agent</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-white/[0.08] hover:text-white",
                  active && "bg-white/10 text-white"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <Badge tone={label.includes("agent") ? "violet" : label === "Live data" ? "green" : "orange"}>{label}</Badge>
      </div>
    </header>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="sticky top-20 hidden h-[calc(100vh-6rem)] w-64 shrink-0 rounded-lg border border-white/10 bg-white/[0.035] p-3 backdrop-blur xl:block">
      <div className="mb-4 px-2 text-xs uppercase tracking-[0.22em] text-slate-500">Workspace</div>
      <div className="space-y-1">
        {[
          ["#score", "机会评分"],
          ["#metrics", "关键指标"],
          ["#competitors", "竞品对比"],
          ["#charts", "数据图表"],
          ["#insights", "痛点与卖点"],
          ["#profit", "利润测算"],
          ["#risks", "风险提示"],
          ["#report", "AI 报告"]
        ].map(([href, label]) => (
          <a key={href} href={href} className="block rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-white/[0.08] hover:text-white">
            {label}
          </a>
        ))}
      </div>
      <div className="mt-6 border-t border-white/10 pt-4">
        {nav.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={cn("mb-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-white/[0.08] hover:text-white", active && "bg-cyanx/10 text-cyan-100")}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </aside>
  );
}

export function PageFrame({ children, withSidebar = false }: { children: React.ReactNode; withSidebar?: boolean }) {
  return (
    <main className="relative min-h-screen overflow-hidden">
      <div className="subtle-grid pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute left-[-10rem] top-28 h-72 w-72 rounded-full bg-cyanx/20 blur-3xl animate-floaty" />
      <div className="pointer-events-none absolute right-[-8rem] top-10 h-80 w-80 rounded-full bg-violetx/20 blur-3xl animate-floaty" />
      <TopNav />
      <div className={cn("relative mx-auto max-w-7xl px-4 py-6 sm:px-6", withSidebar && "flex gap-6")}>
        {withSidebar && <Sidebar />}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </main>
  );
}
