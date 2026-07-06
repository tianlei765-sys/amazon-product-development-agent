"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Download, Edit3, FileText, RefreshCw, Save } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";
import { reportSections, risks, task } from "@/lib/mock-data";
import { reportUrlForTask } from "@/lib/task-links";

const REPORT_VERSION = "4";

type ReportSection = {
  title: string;
  content: string;
};

type BackendReport = {
  task_id: string;
  query: string;
  marketplace: string;
  generated_at: string;
  used_ai: boolean;
  ai_provider: string;
  ai_model: string;
  data_source: "mock" | "playwright_live" | "firecrawl_live";
  score: {
    total_score: number;
    grade: string;
    recommendation: string;
  };
  profit?: {
    suggested_price_range: string;
  };
  sections: ReportSection[];
  report_markdown: string;
  risks: Array<{
    type: string;
    level: "low" | "medium" | "high";
    description: string;
    mitigation: string;
  }>;
  differentiation_ideas: string[];
  data_quality_notes: string[];
};

type ReportTask = {
  task_id: string;
  query: string;
  marketplace: string;
  created_at: string;
  status: string;
  score?: number | null;
  grade?: string | null;
};

function levelLabel(level: string) {
  return level === "high" ? "高" : level === "medium" ? "中" : level === "low" ? "低" : level;
}

function levelTone(level: string) {
  const value = levelLabel(level);
  return value === "高" ? "red" : value === "中" ? "orange" : "green";
}

export function ReportPage() {
  const fallbackSections = useMemo(() => reportSections.map(([title, content]) => ({ title, content })), []);
  const fallbackMarkdown = useMemo(() => fallbackSections.map((section) => `## ${section.title}\n${section.content}`).join("\n\n"), [fallbackSections]);
  const [report, setReport] = useState<BackendReport | null>(null);
  const [sections, setSections] = useState<ReportSection[]>(fallbackSections);
  const [content, setContent] = useState(fallbackMarkdown);
  const [editing, setEditing] = useState(false);
  const [toast, setToast] = useState("");
  const [exporting, setExporting] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [library, setLibrary] = useState<ReportTask[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);

  useEffect(() => {
    void loadReportLibrary();
    void loadCurrentReport();
  }, []);

  function selectedTaskId() {
    const params = new URLSearchParams(window.location.search);
    return params.get("taskId") || localStorage.getItem("apda:task-id") || "";
  }

  async function loadReportLibrary() {
    setLoadingLibrary(true);
    try {
      const rows = await fetch(apiUrl("/api/v1/amazon-agent/tasks")).then((res) => {
        if (!res.ok) throw new Error(`报告库读取失败：${res.status}`);
        return res.json() as Promise<ReportTask[]>;
      });
      setLibrary(rows.filter((row) => row.status === "completed"));
    } catch {
      setLibrary([]);
    } finally {
      setLoadingLibrary(false);
    }
  }

  async function loadCurrentReport(taskIdOverride?: string) {
    setLoading(true);
    setError("");
    try {
      const taskId = taskIdOverride || selectedTaskId();
      const cached = localStorage.getItem("apda:last-live-report");
      const cachedVersion = localStorage.getItem("apda:last-live-report-version");
      if (taskId) {
        const status = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}`)).then((res) => {
          if (!res.ok) throw new Error(`任务不存在：${res.status}`);
          return res.json() as Promise<{ status: string; progress?: number; current_step?: string; query?: string }>;
        });
        if (status.status !== "completed") {
          setError(`当前任务还未完成：${status.status} · ${status.progress ?? 0}%${status.current_step ? ` · ${status.current_step}` : ""}`);
          if (status.query) localStorage.setItem("apda:last-search-query", status.query);
          return;
        }
        const loaded = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}/report`)).then((res) => {
          if (!res.ok) throw new Error(`当前任务报告还未生成：${res.status}`);
          return res.json();
        });
        applyReport(loaded);
        localStorage.setItem("apda:last-live-report", JSON.stringify(loaded));
        localStorage.setItem("apda:last-live-report-version", REPORT_VERSION);
        localStorage.setItem("apda:last-search-query", loaded.query);
        localStorage.setItem("apda:task-id", loaded.task_id);
        window.history.replaceState(null, "", reportUrlForTask(loaded.task_id));
        return;
      }
      if (cached && cachedVersion === REPORT_VERSION) {
        applyReport(JSON.parse(cached));
        return;
      }
      setError("当前没有已完成的智能体报告，正在显示默认 mock report。");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "读取报告失败");
    } finally {
      setLoading(false);
    }
  }

  async function openReport(taskId: string) {
    localStorage.setItem("apda:task-id", taskId);
    await loadCurrentReport(taskId);
  }

  function applyReport(nextReport: BackendReport) {
    setReport(nextReport);
    setSections(nextReport.sections?.length ? nextReport.sections : fallbackSections);
    setContent(nextReport.report_markdown || fallbackMarkdown);
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 1800);
  }

  function copy() {
    navigator.clipboard?.writeText(content);
    showToast("Markdown 已复制");
  }

  async function save() {
    if (!report) {
      showToast("保存成功（本地 Demo）");
      return;
    }
    await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${report.task_id}/report`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report_markdown: content })
    });
    showToast("保存成功");
  }

  async function exportFile(type: "PDF" | "Word") {
    setExporting(type);
    try {
      if (report) {
        const exported = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${report.task_id}/export`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ format: type === "PDF" ? "pdf" : "word" })
        }).then((res) => {
          if (!res.ok) throw new Error(`导出失败：${res.status}`);
          return res.json() as Promise<{ download_url?: string; filename?: string }>;
        });
        if (exported.download_url) {
          const link = document.createElement("a");
          link.href = apiUrl(exported.download_url);
          link.download = exported.filename || "";
          document.body.appendChild(link);
          link.click();
          link.remove();
        }
      }
      showToast(`${type} 导出完成`);
    } catch (exportError) {
      showToast(exportError instanceof Error ? exportError.message : `${type} 导出失败`);
    } finally {
      setExporting("");
    }
  }

  const displaySections = editing
    ? sections
    : (report?.sections?.length ? report.sections : fallbackSections);
  const displayRisks = report?.risks?.length
    ? report.risks.map((risk) => ({
        type: risk.type,
        level: levelLabel(risk.level),
        text: risk.description,
        advice: risk.mitigation
      }))
    : risks;

  return (
    <PageFrame>
      <div className="grid gap-5 py-6 xl:grid-cols-[230px_1fr_320px]">
        <Card className="h-fit p-4 xl:sticky xl:top-24">
          <div className="mb-3 text-xs uppercase tracking-[0.2em] text-slate-500">Report Library</div>
          <div className="mb-5 max-h-72 space-y-2 overflow-y-auto pr-1">
            {loadingLibrary && <div className="rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-slate-400">同步报告库...</div>}
            {!loadingLibrary && !library.length && <div className="rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-slate-400">暂无已完成报告</div>}
            {library.map((item) => (
              <button
                key={item.task_id}
                onClick={() => openReport(item.task_id)}
                className={`block w-full rounded-lg border px-3 py-2 text-left transition hover:border-cyanx/40 hover:bg-cyanx/10 ${
                  report?.task_id === item.task_id ? "border-cyanx/45 bg-cyanx/10" : "border-white/10 bg-white/[0.035]"
                }`}
              >
                <div className="line-clamp-1 text-sm font-medium text-white">{item.query}</div>
                <div className="mt-1 text-xs text-slate-500">{item.marketplace} · {item.score ? `${item.score}/100` : "未评分"}</div>
              </button>
            ))}
          </div>
          <div className="mb-3 text-xs uppercase tracking-[0.2em] text-slate-500">Report Index</div>
          <nav className="space-y-1">
            {displaySections.map((section) => (
              <a key={section.title} href={`#${section.title}`} className="block rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-white/[0.08] hover:text-white">
                {section.title}
              </a>
            ))}
          </nav>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-white/10 p-5">
            <div className="flex flex-wrap gap-2">
              <Badge tone={report ? "green" : "cyan"}>{report ? "Current report" : "Mock report"}</Badge>
              {report && <Badge tone={report.used_ai ? "violet" : "orange"}>{report.used_ai ? `${report.ai_provider} agent` : "Rules fallback"}</Badge>}
              {report?.data_source === "playwright_live" && <Badge tone="green">Playwright live data</Badge>}
              {report?.data_source === "firecrawl_live" && <Badge tone="green">Firecrawl live data</Badge>}
            </div>
            <h1 className="mt-3 text-3xl font-semibold text-white">AI 产品立项报告：{report?.query || task.keyword}</h1>
            <p className="mt-2 text-slate-400">
              产品机会评级：{report?.score.grade || "B+"} · 机会评分：{report?.score.total_score ?? task.score}/100 · 建议售价：{report?.profit?.suggested_price_range || "$24.99-$29.99"}
            </p>
            {error && <p className="mt-2 text-sm text-orange-100">{error}</p>}
            {loading && <p className="mt-2 text-sm text-cyan-100">正在读取当前智能体报告...</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => loadCurrentReport()}><RefreshCw className="h-4 w-4" />刷新报告</Button>
              <Button variant={editing ? "secondary" : "ghost"} onClick={() => setEditing((value) => !value)}><Edit3 className="h-4 w-4" />编辑</Button>
              <Button variant="ghost" onClick={save}><Save className="h-4 w-4" />保存</Button>
              <Button variant="ghost" onClick={copy}><Copy className="h-4 w-4" />复制 Markdown</Button>
              <Button variant="secondary" onClick={() => exportFile("PDF")} disabled={!!exporting}><Download className="h-4 w-4" />{exporting === "PDF" ? "导出中" : "导出 PDF"}</Button>
              <Button onClick={() => exportFile("Word")} disabled={!!exporting}><FileText className="h-4 w-4" />{exporting === "Word" ? "导出中" : "导出 Word"}</Button>
            </div>
          </div>
          <motion.div layout className="p-5">
            {editing ? (
              <motion.textarea
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                className="min-h-[780px] w-full rounded-lg border border-cyanx/25 bg-black/[0.24] p-4 font-mono text-sm leading-7 text-slate-100 outline-none focus:shadow-glow"
              />
            ) : (
              <article className="prose prose-invert max-w-none">
                {displaySections.map((section) => (
                  <section id={section.title} key={section.title} className="scroll-mt-24 border-b border-white/10 py-6 last:border-b-0">
                    <h2 className="text-xl font-semibold text-white">{section.title}</h2>
                    <p className="mt-3 whitespace-pre-wrap leading-8 text-slate-300">{section.content}</p>
                  </section>
                ))}
              </article>
            )}
          </motion.div>
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="font-semibold text-white">AI 建议</h2>
            <div className="mt-3 space-y-3 text-sm leading-6 text-slate-300">
              {report?.differentiation_ideas?.length ? (
                report.differentiation_ideas.slice(0, 5).map((idea) => <p key={idea}>{idea}</p>)
              ) : (
                <>
                  <p>首批 SKU 建议聚焦 24oz / 32oz，减少 40oz 大容量带来的物流和包装成本。</p>
                  <p>外观不要靠近热门杯型轮廓，优先做杯盖、清洗结构和防滑底座差异化。</p>
                </>
              )}
            </div>
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold text-white">风险提醒</h2>
            <div className="mt-3 space-y-2">
              {displayRisks.slice(0, 5).map((risk) => (
                <div key={risk.type} className="rounded-lg border border-white/10 bg-white/[0.035] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-white">{risk.type}</span>
                    <Badge tone={levelTone(risk.level) as any}>{risk.level}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-400">{risk.text}</p>
                  {"advice" in risk && <p className="mt-2 text-xs leading-5 text-cyan-100">{risk.advice}</p>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-950/90 px-4 py-3 text-sm text-emerald-100 shadow-card backdrop-blur">
            <Check className="h-4 w-4" />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </PageFrame>
  );
}
