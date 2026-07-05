"use client";

import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Bot, DatabaseZap, FileText, PackageSearch, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { Button, Card, Field, Select } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";
import { collectionModeHint, collectionModeLabel, createAnalysisPayload, type CollectionMode } from "@/lib/collection-mode";
import { readAgentSettings } from "@/lib/settings";
import { rememberTask } from "@/lib/task-history";
import { useEffect, useState } from "react";

const highlights = [
  { icon: DatabaseZap, title: "实时竞品采集", text: "读取 Amazon 公开搜索结果，整理 ASIN、价格、评分、评论数和主图。" },
  { icon: Sparkles, title: "DeepSeek 参与决策", text: "把竞品数据交给 AI，动态生成机会评分、痛点、卖点和风险判断。" },
  { icon: TrendingUp, title: "利润与风险测算", text: "联动售价、FBA、ACOS、退货率和合规风险，判断是否值得小批量测试。" },
  { icon: FileText, title: "AI 立项报告生成", text: "输出可编辑、可复制、可导出的结构化报告。" }
];

const agentSteps = [
  ["01", "输入关键词 / ASIN / URL"],
  ["02", "采集竞品搜索结果"],
  ["03", "DeepSeek 选品分析"],
  ["04", "输出立项报告"]
];

const examples = [
  { label: "kitchen knife", value: "kitchen knife" },
  { label: "portable blender", value: "portable blender" },
  { label: "desk cable organizer", value: "desk cable organizer" },
  { label: "dog grooming kit", value: "dog grooming kit" },
  { label: "示例 ASIN", value: "B007HAE5GQ" },
  { label: "示例商品链接", value: "https://www.amazon.com/dp/B007HAE5GQ" }
];

function detectSourceType(value: string) {
  const input = value.trim();
  if (/^https?:\/\/.+amazon\./i.test(input)) return "amazon_url";
  if (/^[A-Z0-9]{10}$/i.test(input)) return "asin";
  return "keyword";
}

export function HomePage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [site, setSite] = useState("US");
  const [count, setCount] = useState("20");
  const [collectionMode, setCollectionMode] = useState<CollectionMode>("fast");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const settings = readAgentSettings();
    setSite(settings.marketplace);
    setCount(settings.maxResults);
    setCollectionMode(settings.collectionMode);
  }, []);

  async function start() {
    const cleanQuery = query.trim();
    if (!cleanQuery) return;
    setStarting(true);
    const sourceType = detectSourceType(cleanQuery);
    localStorage.setItem("apda-task", JSON.stringify({ query: cleanQuery, site, count, sourceType, collectionMode }));
    localStorage.setItem("apda:last-search-query", cleanQuery);
    localStorage.removeItem("apda:last-live-report");
    localStorage.removeItem("apda:last-live-report-version");
    localStorage.removeItem("apda:pending-live-search");
    localStorage.removeItem("apda:task-id");

    try {
      const created = await fetch(apiUrl("/api/v1/amazon-agent/tasks"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createAnalysisPayload({
          query: cleanQuery,
          marketplace: site,
          maxResults: count,
          sourceType,
          collectionMode
        }))
      }).then((res) => {
        if (!res.ok) throw new Error(`创建智能体任务失败：${res.status}`);
        return res.json();
      });
      localStorage.setItem("apda:task-id", created.task_id);
      rememberTask({
        task_id: created.task_id,
        query: cleanQuery,
        marketplace: site,
        created_at: new Date().toISOString(),
        status: created.status || "pending",
        export_status: "not_exported"
      });
      router.push("/analysis");
    } catch (error) {
      localStorage.setItem("apda:start-error", error instanceof Error ? error.message : "创建智能体任务失败");
      router.push("/analysis");
    } finally {
      setStarting(false);
    }
  }

  return (
    <PageFrame>
      <section className="grid min-h-[calc(100vh-7rem)] items-center gap-8 py-8 lg:grid-cols-[1.05fr_0.95fr]">
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }}>
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyanx/25 bg-cyanx/10 px-3 py-1 text-sm text-cyan-100">
            <Bot className="h-4 w-4" />
            跨境电商 AI 产品开发决策系统
          </div>
          <h1 className="max-w-4xl text-balance text-4xl font-semibold leading-tight text-white sm:text-6xl">
            输入一个关键词，生成亚马逊产品机会分析报告
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-8 text-slate-300 sm:text-lg">
            自动分析竞品数据、评论痛点、利润空间、运营风险和差异化机会，帮助产品开发团队更快完成新品立项判断。
          </p>

          <Card className="mt-8 p-3 sm:p-4">
            <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto_auto_auto]">
              <Field
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="关键词 / ASIN / Amazon 商品链接，例如 knife 或 https://www.amazon.com/dp/..."
                className="h-14 text-base"
              />
              <Select value={site} onChange={(event) => setSite(event.target.value)} className="h-14">
                <option>US</option>
                <option>UK</option>
                <option>DE</option>
                <option>JP</option>
              </Select>
              <Select value={count} onChange={(event) => setCount(event.target.value)} className="h-14">
                <option>10</option>
                <option>20</option>
                <option>30</option>
              </Select>
              <Select value={collectionMode} onChange={(event) => setCollectionMode(event.target.value as CollectionMode)} className="h-14">
                <option value="fast">快速采集</option>
                <option value="deep">深度补采</option>
              </Select>
              <Button onClick={start} disabled={starting || !query.trim()} className="h-14 px-6">
                {starting ? "正在创建智能体任务" : "开始分析"}
              </Button>
            </div>
            <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-xs leading-5 text-slate-300">
              当前模式：<span className="text-cyan-100">{collectionModeLabel(collectionMode)}</span> · {collectionModeHint(collectionMode)}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-400">
              {examples.map((item) => (
                <button key={item.label} onClick={() => setQuery(item.value)} className="rounded-full border border-white/10 px-3 py-1.5 hover:border-cyanx/50 hover:text-cyan-100">
                  {item.label}
                </button>
              ))}
            </div>
          </Card>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {highlights.map((item, index) => {
              const Icon = item.icon;
              return (
                <Card key={item.title} delay={index * 0.09} className="p-4">
                  <Icon className="mb-4 h-5 w-5 text-cyan-200" />
                  <h3 className="font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-400">{item.text}</p>
                </Card>
              );
            })}
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.15, duration: 0.7 }} className="relative">
          <Card className="relative overflow-hidden p-5">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="text-sm font-semibold text-white">AI Product Discovery Console</div>
                <div className="mt-1 text-xs text-slate-400">Keyword · ASIN · Amazon URL</div>
              </div>
              <div className="flex items-center gap-2 rounded-full border border-violet-300/25 bg-violet-300/10 px-3 py-1 text-xs text-violet-100">
                <Sparkles className="h-3.5 w-3.5" />
                DeepSeek Agent
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_0.86fr]">
              <div className="space-y-4">
                <div className="rounded-lg border border-cyanx/25 bg-cyanx/10 p-4">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-cyan-50">
                    <PackageSearch className="h-4 w-4" />
                    Search Intent
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/25 px-4 py-3 text-sm leading-6 text-slate-200">
                    输入任意产品词，智能体自动判断品类、竞品强度、利润空间与开发机会
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["knife", "makeup bag", "pet feeder", "car organizer"].map((item) => (
                      <span key={item} className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-slate-300">{item}</span>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["竞品信号", "Top ASIN · Price · Rating · Reviews", "from-cyanx to-violetx"],
                    ["机会评分", "Demand · Competition · Margin · Risk", "from-violetx to-orangex"]
                  ].map(([title, text, gradient]) => (
                    <div key={title} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
                      <div className="text-sm font-semibold text-white">{title}</div>
                      <div className="mt-2 text-xs leading-5 text-slate-400">{text}</div>
                      <div className="mt-4 space-y-2">
                        {[74, 58, 86].map((width, barIndex) => (
                          <div key={barIndex} className="h-2 rounded-full bg-white/[0.08]">
                            <motion.div initial={{ width: 0 }} animate={{ width: `${width}%` }} transition={{ delay: 0.35 + barIndex * 0.08, duration: 0.8 }} className={`h-full rounded-full bg-gradient-to-r ${gradient}`} />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/[0.2] p-4">
                <div className="mb-4 flex items-center justify-between">
                  <div className="text-sm font-semibold text-white">Agent Workflow</div>
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                </div>
                <div className="space-y-3">
                  {agentSteps.map(([index, label], stepIndex) => (
                    <motion.div
                      key={label}
                      initial={{ opacity: 0, x: 16 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.25 + stepIndex * 0.1 }}
                      className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.035] p-3"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-cyanx/10 text-xs font-semibold text-cyan-100">{index}</span>
                      <span className="text-sm text-slate-200">{label}</span>
                    </motion.div>
                  ))}
                </div>
                <div className="mt-4 rounded-lg border border-orange-300/20 bg-orange-300/10 p-3">
                  <div className="text-xs uppercase tracking-[0.18em] text-orange-100">Decision Output</div>
                  <div className="mt-2 text-lg font-semibold text-white">动态评分 · 风险提示 · 开发建议</div>
                  <div className="mt-1 text-xs leading-5 text-slate-400">不是固定模板，报告由当前搜索词和采集结果驱动。</div>
                </div>
              </div>
            </div>
          </Card>
        </motion.div>
      </section>
    </PageFrame>
  );
}
