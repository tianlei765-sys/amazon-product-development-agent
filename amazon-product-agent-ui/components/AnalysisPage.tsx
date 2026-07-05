"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, CircleDashed, Database, FileCheck, FileText, ListFilter, Loader2, RefreshCw, Sparkles, Wand2, XCircle } from "lucide-react";
import { Button, Card, Badge } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";
import { dashboardUrlForTask } from "@/lib/task-links";
import { rememberTask } from "@/lib/task-history";

const stepIcons = [Database, ListFilter, Database, Wand2, Sparkles, FileCheck, CheckCircle2, FileText] as const;

type BackendStep = {
  order: number;
  name: string;
  status: "pending" | "running" | "completed" | "failed";
  progress: number;
  message: string;
};

type BackendTask = {
  task_id: string;
  query: string;
  marketplace: string;
  max_results: number;
  status: "pending" | "collecting" | "analyzing" | "completed" | "failed" | "cancelled";
  progress: number;
  current_step: string;
  logs: string[];
  steps: BackendStep[];
  error?: string | null;
  used_ai?: boolean;
  ai_provider?: string;
  data_source?: string;
};

const fallbackSteps: BackendStep[] = [
  "采集 Amazon 搜索结果",
  "筛选 Top 竞品",
  "采集竞品详情和评论",
  "清洗并结构化数据",
  "AI 分析卖点、痛点和机会",
  "利润和风险测算",
  "生成机会评分",
  "输出产品立项报告"
].map((name, index) => ({ order: index + 1, name, status: "pending", progress: 0, message: "" }));

export function AnalysisPage() {
  const [taskMeta, setTaskMeta] = useState({ query: "insulated water bottle", site: "US", count: "20" });
  const [taskId, setTaskId] = useState("");
  const [backendTask, setBackendTask] = useState<BackendTask | null>(null);
  const [error, setError] = useState("");
  const steps = backendTask?.steps?.length ? backendTask.steps : fallbackSteps;
  const completed = backendTask?.status === "completed";
  const cancelled = backendTask?.status === "cancelled";
  const failed = backendTask?.status === "failed" || Boolean(error);
  const stopped = failed || cancelled;
  const progress = backendTask?.progress ?? 0;
  const visibleLogs = useMemo(() => backendTask?.logs || (error ? [error] : ["正在连接 Amazon Product Development Agent..."]), [backendTask?.logs, error]);

  useEffect(() => {
    const saved = localStorage.getItem("apda-task");
    const savedTaskId = localStorage.getItem("apda:task-id") || "";
    const startError = localStorage.getItem("apda:start-error") || "";
    if (saved) setTaskMeta(JSON.parse(saved));
    if (savedTaskId) setTaskId(savedTaskId);
    if (startError) {
      setError(startError);
      localStorage.removeItem("apda:start-error");
    }
  }, []);

  useEffect(() => {
    if (!taskId || stopped) return;
    let pollStopped = false;
    async function poll() {
      try {
        const status = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}`)).then((res) => {
          if (!res.ok) throw new Error(`读取智能体任务失败：${res.status}`);
          return res.json();
        });
        if (pollStopped) return;
        setBackendTask(status);
        rememberTask({
          task_id: status.task_id,
          query: status.query,
          marketplace: status.marketplace,
          created_at: new Date().toISOString(),
          status: status.status,
          export_status: "not_exported"
        });
        if (status.status === "completed") {
          const report = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}/report`)).then((res) => res.json());
          localStorage.setItem("apda:last-live-report", JSON.stringify(report));
          localStorage.setItem("apda:last-live-report-version", "4");
          localStorage.setItem("apda:last-search-query", report.query || status.query);
          localStorage.removeItem("apda:pending-live-search");
          rememberTask({
            task_id: status.task_id,
            query: report.query || status.query,
            marketplace: report.marketplace || status.marketplace,
            created_at: new Date().toISOString(),
            status: "completed",
            score: report.score?.total_score ?? null,
            grade: report.score?.grade ?? null,
            export_status: "not_exported"
          });
          return;
        }
        if (status.status === "failed") {
          setError(status.error || "智能体任务失败");
          return;
        }
        if (status.status === "cancelled") {
          return;
        }
        window.setTimeout(poll, 1100);
      } catch (pollError) {
        if (!pollStopped) setError(pollError instanceof Error ? pollError.message : "读取智能体任务失败");
      }
    }
    void poll();
    return () => {
      pollStopped = true;
    };
  }, [taskId, stopped]);

  async function retry() {
    if (!taskId) return;
    setError("");
    const created = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}/retry`), { method: "POST" }).then((res) => res.json());
    localStorage.setItem("apda:task-id", created.task_id);
    rememberTask({
      task_id: created.task_id,
      query: taskMeta.query,
      marketplace: taskMeta.site,
      created_at: new Date().toISOString(),
      status: created.status || "pending",
      export_status: "not_exported"
    });
    localStorage.removeItem("apda:last-live-report");
    localStorage.removeItem("apda:last-live-report-version");
    setTaskId(created.task_id);
    setBackendTask(null);
  }

  async function cancel() {
    if (!taskId || completed || stopped) return;
    const updated = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}/cancel`), { method: "POST" }).then((res) => {
      if (!res.ok) throw new Error(`取消任务失败：${res.status}`);
      return res.json();
    });
    setBackendTask(updated);
    rememberTask({
      task_id: updated.task_id,
      query: updated.query,
      marketplace: updated.marketplace,
      created_at: new Date().toISOString(),
      status: updated.status,
      export_status: "not_exported"
    });
  }

  const statusLabel = cancelled ? "已取消" : failed ? "失败" : completed ? "已完成" : backendTask?.status === "collecting" ? "采集中" : backendTask?.status === "analyzing" ? "DeepSeek 分析中" : "等待中";

  return (
    <PageFrame>
      <div className="mx-auto max-w-6xl py-8">
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge tone={failed || cancelled ? "red" : completed ? "green" : "cyan"}>{statusLabel}</Badge>
              {backendTask?.data_source === "playwright_live" && <Badge tone="green">Playwright live data</Badge>}
              <Badge tone={backendTask?.used_ai ? "violet" : "orange"}>{backendTask?.used_ai ? `${backendTask.ai_provider || "AI"} agent` : "AI analyzing"}</Badge>
            </div>
            <h1 className="mt-3 text-3xl font-semibold text-white">正在分析：{backendTask?.query || taskMeta.query}</h1>
            <p className="mt-2 text-slate-400">
              Marketplace {backendTask?.marketplace || taskMeta.site} · 最大采集数量 {backendTask?.max_results || taskMeta.count} · {backendTask?.current_step || "正在启动智能体任务"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={cancel} disabled={!taskId || completed || stopped}>
              <XCircle className="h-4 w-4" />
              取消任务
            </Button>
            <Button variant="ghost" onClick={retry} disabled={!taskId || !stopped}>
              <RefreshCw className="h-4 w-4" />
              重试任务
            </Button>
          </div>
        </div>

        <div className="mb-6 h-2 overflow-hidden rounded-full bg-white/[0.08]">
          <motion.div className="h-full rounded-full bg-gradient-to-r from-cyanx via-violetx to-orangex" animate={{ width: `${stopped ? Math.max(progress, 42) : progress}%` }} transition={{ duration: 0.6 }} />
        </div>

        {stopped && (
          <Card className="mb-6 border-red-400/30 p-4">
            <div className="font-semibold text-red-100">{cancelled ? "智能体任务已取消" : "智能体任务中断"}</div>
            <p className="mt-1 text-sm text-slate-400">{error || backendTask?.error || (cancelled ? "你可以调整关键词后重新创建分析，或直接重试任务。" : "请重试任务。")}</p>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <Card className="p-4 sm:p-5">
            <div className="grid gap-3">
              {steps.map((step, index) => {
                const Icon = stepIcons[index] || Sparkles;
                const done = step.status === "completed";
                const active = step.status === "running" && !stopped;
                return (
                  <motion.div
                    key={step.name}
                    layout
                    className={`flex items-center gap-4 rounded-lg border p-4 transition ${
                      done
                        ? "border-emerald-300/22 bg-emerald-300/8"
                        : active
                          ? "animate-pulseGlow border-cyanx/45 bg-cyanx/10"
                          : step.status === "failed"
                            ? "border-red-300/30 bg-red-500/10"
                            : "border-white/10 bg-white/[0.035]"
                    }`}
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.06]">
                      {done ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : active ? <Loader2 className="h-5 w-5 animate-spin text-cyan-200" /> : <Icon className="h-5 w-5 text-slate-400" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-white">{step.order}. {step.name}</div>
                      <div className="mt-1 text-sm text-slate-500">{step.message || (done ? "已完成" : active ? "处理中" : "等待执行")}</div>
                    </div>
                    {active && <CircleDashed className="h-5 w-5 text-cyan-200" />}
                  </motion.div>
                );
              })}
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold text-white">智能体实时日志</h2>
              <span className="text-xs text-slate-500">{progress}%</span>
            </div>
            <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
              <AnimatePresence>
                {visibleLogs.map((log, index) => (
                  <motion.div
                    key={`${log}-${index}`}
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    className="rounded-lg border border-white/10 bg-black/[0.18] p-3 text-sm leading-6 text-slate-300"
                  >
                    <span className="mr-2 text-cyan-300">{String(index + 1).padStart(2, "0")}</span>
                    {log}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            <AnimatePresence>
              {completed && (
                <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mt-6">
                  <Link href={dashboardUrlForTask(backendTask?.task_id || taskId)}>
                    <Button className="w-full">查看 DeepSeek 分析结果</Button>
                  </Link>
                </motion.div>
              )}
            </AnimatePresence>
          </Card>
        </div>
      </div>
    </PageFrame>
  );
}
