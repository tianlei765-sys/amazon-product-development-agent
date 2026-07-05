"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { RefreshCw, Search } from "lucide-react";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";
import { historyTasks } from "@/lib/mock-data";
import { reportUrlForTask } from "@/lib/task-links";
import { LocalTaskHistoryItem, mergeTaskHistory, readLocalTaskHistory, saveLocalTaskHistory } from "@/lib/task-history";

type HistoryRow = LocalTaskHistoryItem & {
  source?: "backend" | "local" | "mock";
};

function normalizeStatus(status: string) {
  const map: Record<string, string> = {
    pending: "等待中",
    collecting: "采集中",
    analyzing: "分析中",
    completed: "已完成",
    failed: "失败",
    cancelled: "已取消"
  };
  return map[status] || status;
}

function statusTone(status: string) {
  if (status === "completed" || status === "已完成") return "green";
  if (status === "failed" || status === "失败" || status === "cancelled" || status === "已取消") return "red";
  if (status === "mock") return "slate";
  return "orange";
}

function mockRows(): HistoryRow[] {
  return historyTasks.map((item, index) => ({
    task_id: `mock_${index}`,
    query: item.keyword,
    marketplace: item.marketplace,
    created_at: item.createdAt,
    status: item.status,
    score: item.score || null,
    export_status: item.export,
    source: "mock"
  }));
}

export function HistoryPage() {
  const [query, setQuery] = useState("");
  const [score, setScore] = useState("all");
  const [sort, setSort] = useState("new");
  const [rowsSource, setRowsSource] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function loadHistory() {
    setLoading(true);
    setMessage("正在同步后端任务历史...");
    try {
      const serverRows = await fetch(apiUrl("/api/v1/amazon-agent/tasks")).then((res) => {
        if (!res.ok) throw new Error(`历史任务接口异常：${res.status}`);
        return res.json() as Promise<LocalTaskHistoryItem[]>;
      });
      const merged = mergeTaskHistory(serverRows.map((item) => ({ ...item, source: "backend" } as HistoryRow)));
      saveLocalTaskHistory(merged);
      setRowsSource(merged.map((item) => ({ ...item, source: serverRows.some((row) => row.task_id === item.task_id) ? "backend" : "local" })));
      setMessage(`已同步 ${serverRows.length} 个后端任务，合并 ${merged.length} 条历史记录。`);
    } catch (error) {
      const localRows = readLocalTaskHistory().map((item) => ({ ...item, source: "local" as const }));
      setRowsSource(localRows.length ? localRows : mockRows());
      setMessage(error instanceof Error ? `${error.message}，已显示本地历史。` : "后端历史读取失败，已显示本地历史。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  const rows = useMemo(() => {
    const base = rowsSource.length ? rowsSource : mockRows();
    return base
      .filter((task) => task.query.toLowerCase().includes(query.toLowerCase()))
      .filter((task) => score === "all" || (score === "high" ? (task.score || 0) >= 75 : (task.score || 0) > 0 && (task.score || 0) < 75))
      .sort((a, b) => sort === "new" ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at));
  }, [query, score, sort, rowsSource]);

  function openTask(row: HistoryRow) {
    localStorage.setItem("apda-task", JSON.stringify({ query: row.query, site: row.marketplace, count: "20" }));
    localStorage.setItem("apda:last-search-query", row.query);
    if (!row.task_id.startsWith("mock_")) localStorage.setItem("apda:task-id", row.task_id);
    if (row.source !== "mock") {
      localStorage.removeItem("apda:last-live-report");
      localStorage.removeItem("apda:last-live-report-version");
    }
  }

  return (
    <PageFrame>
      <div className="py-6">
        <Card className="mb-5 p-5">
          <Badge tone="cyan">Task history</Badge>
          <h1 className="mt-3 text-3xl font-semibold text-white">历史分析任务</h1>
          <p className="mt-2 text-slate-400">搜索、筛选并回到过去生成的产品机会分析结果。真实任务来自 FastAPI 后端，本地记录用于服务重启后的兜底。</p>
          <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_auto_auto_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
              <Field value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索关键词" className="pl-9" />
            </div>
            <Select value={score} onChange={(e) => setScore(e.target.value)}>
              <option value="all">全部评分</option>
              <option value="high">75 分以上</option>
              <option value="mid">75 分以下</option>
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="new">按时间倒序</option>
              <option value="old">按时间正序</option>
            </Select>
            <Button variant="ghost" onClick={() => loadHistory()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              {loading ? "同步中" : "刷新"}
            </Button>
          </div>
          {message && <div className="mt-4 rounded-lg border border-cyanx/25 bg-cyanx/10 p-3 text-sm text-cyan-100">{message}</div>}
        </Card>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-white/[0.035] text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {["关键词", "Marketplace", "创建时间", "状态", "机会评分", "报告入口", "导出状态"].map((head) => (
                    <th key={head} className="px-4 py-3">{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <motion.tr initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05 }} key={row.task_id} className="border-t border-white/10 transition hover:bg-cyanx/[0.08]">
                    <td className="px-4 py-4">
                      <div className="font-medium text-white">{row.query}</div>
                      <div className="mt-1 text-xs text-slate-500">{row.task_id}</div>
                    </td>
                    <td className="px-4 py-4 text-slate-300">{row.marketplace}</td>
                    <td className="px-4 py-4 text-slate-300">{row.created_at.replace("T", " ").slice(0, 19)}</td>
                    <td className="px-4 py-4"><Badge tone={statusTone(row.status) as any}>{normalizeStatus(row.status)}</Badge></td>
                    <td className="px-4 py-4 text-slate-300">{row.score ? `${row.score}/100${row.grade ? ` · ${row.grade}` : ""}` : "-"}</td>
                    <td className="px-4 py-4">
                      <Link href={row.status === "completed" || row.status === "已完成" ? reportUrlForTask(row.task_id) : "/analysis"} onClick={() => openTask(row)}>
                        <Button variant="ghost" className="h-9">查看</Button>
                      </Link>
                    </td>
                    <td className="px-4 py-4 text-slate-300">{row.export_status || "not_exported"}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </PageFrame>
  );
}
