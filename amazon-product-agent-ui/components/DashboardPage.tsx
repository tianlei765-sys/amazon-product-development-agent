"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { ArrowDownUp, BrainCircuit, CheckCircle2, Copy, Download, ExternalLink, FileText, Filter, PackageCheck, Sparkles, Star, TrendingUp, X } from "lucide-react";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";
import { collectionModeHint, collectionModeLabel, createAnalysisPayload, createDeepEnrichmentPayload, type CollectionMode } from "@/lib/collection-mode";
import { summarizeDataQuality } from "@/lib/data-quality";
import { readAgentSettings } from "@/lib/settings";
import { listingUrlForTask, reportUrlForTask } from "@/lib/task-links";
import { rememberTask } from "@/lib/task-history";
import { compact, currency } from "@/lib/utils";
import {
  Competitor,
  competitors,
  painPoints,
  priceDistribution,
  reportSections,
  riskShare,
  risks,
  scoreDimensions,
  sellingPoints,
  task
} from "@/lib/mock-data";

type BackendReport = {
  task_id: string;
  query: string;
  marketplace: string;
  data_source: "mock" | "playwright_live" | "firecrawl_live";
  mock_data: boolean;
  used_ai?: boolean;
  ai_provider?: string;
  ai_model?: string;
  collection_warnings: string[];
  score?: {
    total_score: number;
    grade: string;
    recommendation: string;
    dimensions: Array<{
      name: string;
      weight_percent: number;
      score: number;
      rationale: string;
    }>;
  };
  key_metrics: Record<string, string | number>;
  competitors: Array<{
    asin: string;
    title: string;
    brand: string;
    price: number;
    rating: number;
    review_count: number;
    bsr: number | null;
    variant_count: number | null;
    coupon: string;
    image_url: string;
    product_url: string;
    opportunity_score: number;
    opportunity_tags: string[];
    risk_tags: string[];
    source?: string;
  }>;
  pain_points?: Array<{
    name: string;
    frequency_percent: number;
    severity: "low" | "medium" | "high";
    complaint_summary: string;
    improvement_suggestion: string;
  }>;
  selling_points?: Array<{
    name: string;
    heat: number;
    competitor_count: number;
  }>;
  risks?: Array<{
    type: string;
    level: "low" | "medium" | "high";
    description: string;
    mitigation: string;
  }>;
  differentiation_ideas?: string[];
  report_markdown?: string;
  agent_insights?: Array<{
    agent_id: string;
    name: string;
    role: string;
    status: "completed" | "fallback" | "failed";
    confidence: number;
    summary: string;
    findings: string[];
    recommendations: string[];
    warnings: string[];
    evidence: string[];
  }>;
  decision_trace?: string[];
};

const LIVE_REPORT_STORAGE_KEY = "apda:last-live-report";
const LIVE_QUERY_STORAGE_KEY = "apda:last-search-query";
const LIVE_REPORT_VERSION_KEY = "apda:last-live-report-version";
const LIVE_REPORT_VERSION = "4";

function isLiveReport(report: BackendReport | null) {
  return Boolean(
    report &&
      (report.data_source === "playwright_live" || report.data_source === "firecrawl_live") &&
      report.mock_data === false &&
      report.competitors.some((item) => item.source?.includes("playwright_live") || item.source?.includes("firecrawl_live"))
  );
}

function reportSourceLabel(report: BackendReport | null) {
  if (report?.data_source === "firecrawl_live") return "Firecrawl live data";
  if (isLiveReport(report)) return "Playwright live data";
  if (report) return report.used_ai ? "AI mock/fallback report" : "Mock/fallback report";
  return task.mockLabel;
}

function detectSourceType(value: string) {
  const input = value.trim();
  if (/^https?:\/\/.+amazon\./i.test(input)) return "amazon_url";
  if (/^[A-Z0-9]{10}$/i.test(input)) return "asin";
  return "keyword";
}

function amazonUrlForInput(value: string) {
  const input = value.trim();
  const sourceType = detectSourceType(input);
  if (sourceType === "amazon_url") return input;
  if (sourceType === "asin") return `https://www.amazon.com/dp/${input.toUpperCase()}`;
  return `https://www.amazon.com/s?k=${encodeURIComponent(input)}`;
}

function amazonUrlForCompetitor(item: Competitor) {
  const isLiveProduct = (item.source?.includes("playwright_live") || item.source?.includes("firecrawl_live")) && item.productUrl && /\/(?:dp|gp\/product)\//i.test(item.productUrl);
  if (isLiveProduct) return item.productUrl as string;
  return `https://www.amazon.com/s?k=${encodeURIComponent(item.title || item.asin)}`;
}

function formatBsr(value: number | null | undefined) {
  return value && value > 0 ? `#${value.toLocaleString()}` : "未采集到";
}

function formatVariantCount(value: number | null | undefined) {
  return value && value > 0 ? value.toLocaleString() : "未公开";
}

function sourcingKeyword(input: string, report: BackendReport | null) {
  const sourceType = detectSourceType(input);
  const candidate = sourceType === "keyword" ? input : report?.competitors?.[0]?.title || input;
  return candidate
    .replace(/^https?:\/\/\S+/i, "")
    .replace(/[“”"']/g, "")
    .replace(/\b(with|for|and|the|a|an|gift|gifts|men|women|dad|mom|new|best|idea)\b/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\s?(inch|in|oz|pcs|pieces|pack)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 2)
    .slice(0, 8)
    .join(" ") || input;
}

function url1688ForInput(input: string, report: BackendReport | null) {
  return `https://s.1688.com/selloffer/offer_search.htm?keywords=${encodeURIComponent(sourcingKeyword(input, report))}`;
}

function mapBackendCompetitors(report: BackendReport | null): Competitor[] {
  if (!report) return competitors;
  return report.competitors.map((item) => ({
    asin: item.asin,
    title: item.title,
    brand: item.brand,
    price: item.price,
    rating: item.rating,
    reviews: item.review_count,
    bsr: item.bsr,
    variants: item.variant_count,
    coupon: item.coupon || "No",
    opportunityScore: item.opportunity_score,
    image: item.image_url,
    productUrl: item.product_url,
    source: item.source,
    opportunityTags: item.opportunity_tags,
    riskTags: item.risk_tags
  }));
}

function AnimatedNumber({ value, prefix = "", suffix = "" }: { value: number; prefix?: string; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let frame = 0;
    const total = 42;
    const id = window.setInterval(() => {
      frame += 1;
      setDisplay(Math.round(value * (1 - Math.pow(1 - frame / total, 3))));
      if (frame >= total) window.clearInterval(id);
    }, 24);
    return () => window.clearInterval(id);
  }, [value]);
  return <span>{prefix}{display.toLocaleString()}{suffix}</span>;
}

function Gauge({ report }: { report: BackendReport | null }) {
  const score = report?.score?.total_score ?? task.score;
  const grade = report?.score?.grade ?? task.grade;
  const recommendation = report?.score?.recommendation ?? task.suggestion;
  const dimensions = report?.score?.dimensions?.length
    ? report.score.dimensions.map((item) => ({ name: item.name, value: item.weight_percent, score: item.score }))
    : scoreDimensions;
  const radius = 76;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  return (
    <Card id="score" className="p-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
        <div className="relative mx-auto h-48 w-48">
          <svg className="-rotate-90" width="192" height="192">
            <circle cx="96" cy="96" r={radius} stroke="rgba(255,255,255,0.1)" strokeWidth="16" fill="none" />
            <motion.circle
              cx="96"
              cy="96"
              r={radius}
              stroke="url(#scoreGradient)"
              strokeWidth="16"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset: offset }}
              transition={{ duration: 1.4, ease: "easeOut" }}
            />
            <defs>
              <linearGradient id="scoreGradient">
                <stop stopColor="#2DE2E6" />
                <stop offset="0.55" stopColor="#8B5CF6" />
                <stop offset="1" stopColor="#FF9F1C" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="text-5xl font-semibold text-white"><AnimatedNumber value={score} /></div>
              <div className="text-sm text-slate-400">/ 100</div>
            </div>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold text-white">产品机会评分</h2>
            <motion.span initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", delay: 0.4 }} className="rounded-lg bg-gradient-to-r from-cyanx to-orangex px-3 py-1 font-semibold text-white">
              等级 {grade}
            </motion.span>
          </div>
          <p className="mt-2 text-slate-300">
            建议：{recommendation}。该评分基于{report?.used_ai ? `${report.ai_provider || "AI"} 智能体分析` : isLiveReport(report) ? "实时竞品采集数据与规则化分析项" : " mock/fallback data"}的市场需求、竞争强度、利润空间、差异化机会与风险可控性。
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {dimensions.map((item) => (
              <div key={item.name}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-slate-300">{item.name}</span>
                  <span className="text-slate-500">{item.value}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/[0.08]">
                  <motion.div className="h-full rounded-full bg-gradient-to-r from-cyanx to-violetx" initial={{ width: 0 }} animate={{ width: `${item.score}%` }} transition={{ duration: 0.9 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function MetricCards({ rows, isLive, painPointCount }: { rows: Competitor[]; isLive: boolean; painPointCount: number }) {
  const avgPrice = rows.reduce((sum, item) => sum + item.price, 0) / rows.length;
  const rated = rows.filter((item) => item.rating);
  const avgRating = rated.reduce((sum, item) => sum + item.rating, 0) / Math.max(1, rated.length);
  const avgReviews = Math.round(rows.reduce((sum, item) => sum + item.reviews, 0) / rows.length);
  const highRisk = rows.filter((item) => item.riskTags.length > 0 && item.opportunityScore < 75).length;
  const prices = rows.map((item) => item.price).filter(Boolean);
  const priceRange = prices.length ? `${currency(Math.min(...prices))} - ${currency(Math.max(...prices))}` : "$0.00 - $0.00";
  const metrics = [
    ["平均售价", currency(avgPrice), "价格带集中", "green"],
    ["平均评分", avgRating.toFixed(1), "Review 壁垒高", "cyan"],
    ["平均评论数", compact(avgReviews), "需求稳定", "violet"],
    ["价格区间", priceRange, "中价位机会", "orange"],
    ["高风险竞品", String(highRisk), "需避开同质化", "red"],
    ["差评痛点", String(painPointCount), "可转化卖点", "green"]
  ];
  return (
    <section id="metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {metrics.map(([label, value, note, tone], index) => (
        <Card key={label} delay={index * 0.05} className="p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm text-slate-400">{label}</div>
              <div className="mt-2 text-2xl font-semibold text-white">{value}</div>
              <div className="mt-2 text-sm text-slate-500">{note}</div>
            </div>
            <Badge tone={tone as any}>
              <TrendingUp className="mr-1 h-3 w-3" />
              {isLive ? "Live" : "Mock"}
            </Badge>
          </div>
        </Card>
      ))}
    </section>
  );
}

function agentTone(status: "completed" | "fallback" | "failed") {
  if (status === "completed") return "green";
  if (status === "failed") return "red";
  return "orange";
}

const fallbackAgentInsights = [
  {
    agent_id: "market_agent",
    name: "市场需求 Agent",
    role: "判断搜索需求、价格带、评论壁垒和竞品集中度",
    status: "fallback" as const,
    confidence: 70,
    summary: "等待真实任务报告载入后展示该搜索词的多 Agent 判断。",
    findings: ["默认看板仍可用于演示数据结构。"],
    recommendations: ["点击搜索并实时采集后生成当前关键词的多 Agent 结论。"],
    warnings: ["当前为演示占位。"],
    evidence: []
  }
];

function AgentCouncil({ report }: { report: BackendReport | null }) {
  const insights = report?.agent_insights?.length ? report.agent_insights : fallbackAgentInsights;
  const trace = report?.decision_trace?.length ? report.decision_trace : ["采集竞品数据", "多 Agent 分析", "协调 Agent 汇总评分与报告"];
  const completedCount = insights.filter((item) => item.status === "completed").length;
  const avgConfidence = Math.round(insights.reduce((sum, item) => sum + item.confidence, 0) / Math.max(1, insights.length));

  return (
    <Card id="agent-council" className="p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="violet"><BrainCircuit className="mr-1 h-3.5 w-3.5" />多 Agent 决策室</Badge>
            <Badge tone={completedCount ? "green" : "orange"}>{completedCount}/{insights.length} AI 子 Agent 完成</Badge>
            <Badge tone="cyan">平均置信度 {avgConfidence}%</Badge>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">市场、评论、利润、风险、Listing 协作判断</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            每个 Agent 独立阅读当前搜索词、竞品字段、利润假设和风险画像，再由协调 Agent 统一生成机会评分与立项报告。
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-black/[0.18] p-3 text-xs leading-6 text-slate-300 lg:w-80">
          {trace.slice(0, 5).map((item, index) => (
            <div key={`${item}-${index}`} className="flex gap-2">
              <CheckCircle2 className="mt-1 h-3.5 w-3.5 shrink-0 text-cyan-200" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-5 grid gap-3 xl:grid-cols-5">
        {insights.map((agent, index) => (
          <motion.div
            key={agent.agent_id}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.45, delay: index * 0.04 }}
            className="rounded-lg border border-white/10 bg-white/[0.035] p-4 transition hover:-translate-y-1 hover:border-cyanx/35 hover:bg-cyanx/[0.07]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-white">{agent.name}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{agent.role}</p>
              </div>
              <Badge tone={agentTone(agent.status) as any}>{agent.confidence}%</Badge>
            </div>
            <p className="mt-3 text-sm leading-6 text-slate-300">{agent.summary}</p>
            <div className="mt-3 space-y-2">
              {(agent.findings || []).slice(0, 2).map((item) => (
                <div key={item} className="rounded-md border border-white/10 bg-black/[0.16] px-3 py-2 text-xs leading-5 text-slate-300">{item}</div>
              ))}
            </div>
            {(agent.recommendations || [])[0] ? (
              <p className="mt-3 text-xs leading-5 text-cyan-100">{agent.recommendations[0]}</p>
            ) : null}
            {(agent.warnings || [])[0] ? (
              <p className="mt-2 text-xs leading-5 text-orange-100">{agent.warnings[0]}</p>
            ) : null}
          </motion.div>
        ))}
      </div>
    </Card>
  );
}

function productImageStyle(image: string) {
  if (image.startsWith("http")) return { backgroundImage: `url(${image})`, backgroundSize: "cover", backgroundPosition: "center" };
  return { background: image || "linear-gradient(135deg, rgba(34,211,238,0.22), rgba(168,85,247,0.28) 55%, rgba(251,146,60,0.22))" };
}

function ProductImage({ image, className, iconClassName = "h-5 w-5" }: { image: string; className: string; iconClassName?: string }) {
  const [failed, setFailed] = useState(false);
  const hasImage = image.startsWith("http") && !failed;
  return (
    <div className={className}>
      {hasImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" onError={() => setFailed(true)} className="h-full w-full rounded-[inherit] object-cover" referrerPolicy="no-referrer" />
      ) : (
        <div className="grid h-full w-full place-items-center rounded-[inherit] border border-white/10 bg-gradient-to-br from-cyan-400/20 via-violet-500/25 to-orange-400/20">
          <PackageCheck className={`${iconClassName} text-cyan-100/85`} />
        </div>
      )}
    </div>
  );
}

function CompetitorTable({ rows: sourceRows, isLive }: { rows: Competitor[]; isLive: boolean }) {
  const [sort, setSort] = useState<keyof Competitor>("opportunityScore");
  const [price, setPrice] = useState("all");
  const [rating, setRating] = useState("all");
  const [active, setActive] = useState<Competitor | null>(null);
  const rows = useMemo(() => {
    return sourceRows
      .filter((item) => price === "all" || (price === "low" ? item.price < 23 : price === "mid" ? item.price >= 23 && item.price <= 30 : item.price > 30))
      .filter((item) => rating === "all" || (rating === "high" ? item.rating >= 4.5 : item.rating < 4.5))
      .sort((a, b) => Number(b[sort]) - Number(a[sort]));
  }, [sort, price, rating, sourceRows]);

  return (
    <Card id="competitors" className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-white/10 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">竞品数据表</h2>
          <p className="mt-1 text-sm text-slate-400">
            {sourceRows.length} 个{isLive ? " Playwright 实时采集" : " mock"}竞品，支持排序、价格与评分筛选。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={sort} onChange={(e) => setSort(e.target.value as keyof Competitor)}>
            <option value="opportunityScore">机会评分排序</option>
            <option value="price">价格排序</option>
            <option value="rating">评分排序</option>
            <option value="reviews">评论数排序</option>
          </Select>
          <Select value={price} onChange={(e) => setPrice(e.target.value)}>
            <option value="all">全部价格</option>
            <option value="low">$23 以下</option>
            <option value="mid">$23-$30</option>
            <option value="high">$30 以上</option>
          </Select>
          <Select value={rating} onChange={(e) => setRating(e.target.value)}>
            <option value="all">全部评分</option>
            <option value="high">4.5+</option>
            <option value="low">4.5 以下</option>
          </Select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead className="bg-white/[0.035] text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {["ASIN", "商品", "品牌", "价格", "评分", "评论数", "BSR", "变体", "Coupon", "机会标签", "链接"].map((head) => (
                <th key={head} className="px-4 py-3">{head}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {rows.map((item) => (
                <motion.tr
                  layout
                  key={item.asin}
                  onClick={() => setActive(item)}
                  className="cursor-pointer border-t border-white/10 transition hover:bg-cyanx/[0.08]"
                >
                  <td className="px-4 py-4 font-mono text-xs text-cyan-200">{item.asin}</td>
                  <td className="max-w-[330px] px-4 py-4">
                    <div className="flex items-center gap-3">
                      <ProductImage image={item.image} className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-900 shadow-inner" />
                      <span className="line-clamp-2 text-slate-200">{item.title}</span>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-slate-300">{item.brand}</td>
                  <td className="px-4 py-4 text-white">{currency(item.price)}</td>
                  <td className="px-4 py-4 text-slate-300"><Star className="mr-1 inline h-4 w-4 fill-orange-300 text-orange-300" />{item.rating}</td>
                  <td className="px-4 py-4 text-slate-300">{item.reviews.toLocaleString()}</td>
                  <td className="px-4 py-4 text-slate-300">{formatBsr(item.bsr)}</td>
                  <td className="px-4 py-4 text-slate-300">{formatVariantCount(item.variants)}</td>
                  <td className="px-4 py-4 text-slate-300">{item.coupon}</td>
                  <td className="px-4 py-4">
                    <div className="flex flex-wrap gap-1.5">
                      {item.opportunityTags.slice(0, 2).map((tag) => <Badge key={tag} tone="green">{tag}</Badge>)}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <a
                      href={amazonUrlForCompetitor(item)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyanx/30 bg-cyanx/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:-translate-y-0.5 hover:border-cyanx/60 hover:bg-cyanx/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      打开
                    </a>
                  </td>
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
      <AnimatePresence>
        {active && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm" onClick={() => setActive(null)}>
            <motion.aside initial={{ x: 420 }} animate={{ x: 0 }} exit={{ x: 420 }} className="absolute right-0 top-0 h-full w-full max-w-md border-l border-white/10 bg-slate-950 p-5 shadow-card" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setActive(null)} className="absolute right-4 top-4 rounded-lg p-2 hover:bg-white/10"><X className="h-5 w-5" /></button>
              <ProductImage image={active.image} className="h-40 overflow-hidden rounded-lg bg-slate-900" iconClassName="h-14 w-14" />
              <h3 className="mt-5 text-xl font-semibold text-white">{active.title}</h3>
              <p className="mt-2 text-slate-400">{active.brand} · {active.asin}</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {[["价格", currency(active.price)], ["评分", active.rating], ["评论数", active.reviews.toLocaleString()], ["机会分", active.opportunityScore]].map(([a, b]) => (
                  <div key={a} className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
                    <div className="text-xs text-slate-500">{a}</div>
                    <div className="mt-1 font-semibold text-white">{b}</div>
                  </div>
                ))}
              </div>
              <div className="mt-5">
                <div className="mb-2 text-sm text-slate-400">机会标签</div>
                <div className="flex flex-wrap gap-2">{active.opportunityTags.map((tag) => <Badge key={tag} tone="green">{tag}</Badge>)}</div>
              </div>
              <div className="mt-5">
                <div className="mb-2 text-sm text-slate-400">风险标签</div>
                <div className="flex flex-wrap gap-2">{active.riskTags.map((tag) => <Badge key={tag} tone="orange">{tag}</Badge>)}</div>
              </div>
              <a
                href={amazonUrlForCompetitor(active)}
                target="_blank"
                rel="noreferrer"
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-cyanx/40 bg-cyanx/15 px-4 py-3 text-sm font-semibold text-cyan-50 transition hover:-translate-y-0.5 hover:border-cyanx/70 hover:bg-cyanx/25"
              >
                <ExternalLink className="h-4 w-4" />
                打开 Amazon 商品页
              </a>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

function Charts({ rows }: { rows: Competitor[] }) {
  const scatter = rows.map((item) => ({ x: item.reviews, y: item.rating, z: item.opportunityScore, name: item.brand }));
  const buckets = [
    { bucket: "$0-20", count: rows.filter((item) => item.price < 20).length },
    { bucket: "$20-25", count: rows.filter((item) => item.price >= 20 && item.price < 25).length },
    { bucket: "$25-30", count: rows.filter((item) => item.price >= 25 && item.price < 30).length },
    { bucket: "$30-35", count: rows.filter((item) => item.price >= 30 && item.price < 35).length },
    { bucket: "$35+", count: rows.filter((item) => item.price >= 35).length }
  ];
  return (
    <section id="charts" className="grid gap-4 xl:grid-cols-2">
      <ChartCard title="价格分布柱状图">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={buckets.some((item) => item.count) ? buckets : priceDistribution}>
            <CartesianGrid stroke="rgba(148,163,184,.12)" vertical={false} />
            <XAxis dataKey="bucket" stroke="#94a3b8" />
            <YAxis stroke="#94a3b8" />
            <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,.12)", borderRadius: 8 }} />
            <Bar dataKey="count" radius={[8, 8, 0, 0]} fill="#2DE2E6" />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <ChartCard title="评分 / 评论数散点图">
        <ResponsiveContainer width="100%" height={260}>
          <ScatterChart>
            <CartesianGrid stroke="rgba(148,163,184,.12)" />
            <XAxis dataKey="x" name="评论数" stroke="#94a3b8" tickFormatter={compact} />
            <YAxis dataKey="y" name="评分" stroke="#94a3b8" domain={[3.7, 5]} />
            <Tooltip cursor={{ strokeDasharray: "3 3" }} contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,.12)", borderRadius: 8 }} />
            <Scatter data={scatter} fill="#FF9F1C" />
          </ScatterChart>
        </ResponsiveContainer>
      </ChartCard>
      <ChartCard title="机会评分雷达图">
        <ResponsiveContainer width="100%" height={280}>
          <RadarChart data={scoreDimensions}>
            <PolarGrid stroke="rgba(148,163,184,.22)" />
            <PolarAngleAxis dataKey="name" stroke="#cbd5e1" />
            <Radar dataKey="score" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.35} />
            <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,.12)", borderRadius: 8 }} />
          </RadarChart>
        </ResponsiveContainer>
      </ChartCard>
      <ChartCard title="风险类型占比图">
        <ResponsiveContainer width="100%" height={280}>
          <PieChart>
            <Pie data={riskShare} dataKey="value" nameKey="name" innerRadius={64} outerRadius={100} paddingAngle={3}>
              {riskShare.map((_, i) => <Cell key={i} fill={["#2DE2E6", "#8B5CF6", "#FF9F1C", "#2DD4BF", "#fb7185", "#94a3b8"][i]} />)}
            </Pie>
            <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,.12)", borderRadius: 8 }} />
          </PieChart>
        </ResponsiveContainer>
      </ChartCard>
    </section>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <h3 className="mb-4 font-semibold text-white">{title}</h3>
      {children}
    </Card>
  );
}

function severityLabel(value: "low" | "medium" | "high") {
  return value === "high" ? "高" : value === "medium" ? "中" : "低";
}

function levelTone(value: string) {
  const normalized = value === "high" ? "高" : value === "medium" ? "中" : value === "low" ? "低" : value;
  return normalized === "高" ? "red" : normalized === "中" ? "orange" : "green";
}

function Insights({ report }: { report: BackendReport | null }) {
  const sellingPointRows = report?.selling_points?.length
    ? report.selling_points.map((item) => ({ name: item.name, heat: item.heat, count: item.competitor_count }))
    : sellingPoints;
  const painPointRows = report?.pain_points?.length
    ? report.pain_points.map((item) => ({
        name: item.name,
        frequency: item.frequency_percent,
        severity: severityLabel(item.severity),
        summary: item.complaint_summary,
        suggestion: item.improvement_suggestion
      }))
    : painPoints;
  const [pain, setPain] = useState(painPointRows[0]);

  useEffect(() => {
    setPain(painPointRows[0]);
  }, [report?.task_id]);

  return (
    <section id="insights" className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
      <Card className="p-5">
        <h2 className="text-xl font-semibold text-white">高频卖点标签</h2>
        <div className="mt-5 flex flex-wrap gap-3">
          {sellingPointRows.map((item, index) => (
            <motion.button
              key={item.name}
              initial={{ opacity: 0, scale: 0.75 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ type: "spring", delay: index * 0.05 }}
              title={`涉及竞品数量：${item.count}`}
              className="rounded-full border border-cyanx/25 bg-cyanx/10 px-4 py-2 text-sm text-cyan-50 transition hover:-translate-y-1 hover:border-cyanx/70 hover:bg-cyanx/[0.18]"
            >
              {item.name} · {item.heat}%
            </motion.button>
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-white">差评痛点标签</h2>
          <Badge tone={levelTone(pain.severity) as any}>当前：{pain.name}</Badge>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {painPointRows.map((item) => (
            <button key={item.name} onClick={() => setPain(item)} className="group rounded-lg border border-white/10 bg-white/[0.04] p-4 text-left transition hover:border-orange-300/45 hover:bg-orange-300/10">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-white">{item.name}</span>
                <Badge tone={levelTone(item.severity) as any}>{item.frequency}%</Badge>
              </div>
              <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-400 group-hover:line-clamp-none">{item.summary}</p>
              <p className="mt-2 text-sm text-cyan-100">{item.suggestion}</p>
            </button>
          ))}
        </div>
      </Card>
    </section>
  );
}

function ProfitCalculator({ rows }: { rows: Competitor[] }) {
  const [values, setValues] = useState({ price: 27.99, cost: 7.6, freight: 1.45, fba: 4.2, commission: 15, acos: 18, returns: 4 });
  const avgPrice = rows.reduce((sum, item) => sum + item.price, 0) / Math.max(1, rows.length);
  const suggestedLow = avgPrice ? avgPrice * 0.92 : 24.99;
  const suggestedHigh = avgPrice ? avgPrice * 1.12 : 29.99;
  useEffect(() => {
    if (avgPrice) {
      setValues((prev) => ({ ...prev, price: Number(avgPrice.toFixed(2)) }));
    }
  }, [avgPrice]);
  const commission = values.price * (values.commission / 100);
  const ad = values.price * (values.acos / 100);
  const returns = values.price * (values.returns / 100);
  const gross = values.price - values.cost - values.freight - values.fba - commission;
  const net = gross - ad - returns;
  const netRate = (net / values.price) * 100;
  const breakeven = values.cost + values.freight + values.fba + ad + returns + commission;
  const chart = [
    { name: "采购", value: values.cost },
    { name: "头程", value: values.freight },
    { name: "FBA", value: values.fba },
    { name: "佣金", value: commission },
    { name: "广告", value: ad },
    { name: "净利", value: Math.max(net, 0) }
  ];
  const set = (key: keyof typeof values, value: number) => setValues((prev) => ({ ...prev, [key]: value }));

  return (
    <Card id="profit" className="p-5">
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">利润测算模块</h2>
          <p className="mt-1 text-sm text-slate-400">调整数值后实时刷新利润结果，全部为 mock 假设。</p>
        </div>
        <Badge tone={netRate >= 20 ? "green" : netRate >= 12 ? "orange" : "red"}>净利率 {netRate.toFixed(1)}%</Badge>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["目标售价", "price", 0, 60],
            ["采购成本", "cost", 0, 20],
            ["头程物流", "freight", 0, 8],
            ["FBA 费用", "fba", 0, 10],
            ["平台佣金 %", "commission", 0, 25],
            ["广告 ACOS %", "acos", 0, 40],
            ["退货率 %", "returns", 0, 15]
          ].map(([label, key, min, max]) => (
            <label key={key as string} className="rounded-lg border border-white/10 bg-white/[0.035] p-3">
              <span className="text-sm text-slate-400">{label}</span>
              <Field type="number" value={values[key as keyof typeof values]} onChange={(e) => set(key as keyof typeof values, Number(e.target.value))} className="mt-2" />
              {(key === "acos" || key === "returns") && <input type="range" min={min as number} max={max as number} value={values[key as keyof typeof values]} onChange={(e) => set(key as keyof typeof values, Number(e.target.value))} className="mt-3 w-full accent-cyan-300" />}
            </label>
          ))}
        </div>
        <div>
          <div className="grid grid-cols-2 gap-3">
            {[["毛利", gross], ["净利润", net], ["盈亏平衡售价", breakeven], ["建议售价区间", 27.99]].map(([label, value]) => (
              <div key={label as string} className="rounded-lg border border-white/10 bg-black/[0.18] p-3">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-semibold text-white">{label === "建议售价区间" ? `${currency(suggestedLow)}-${currency(suggestedHigh)}` : currency(value as number)}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart}>
                <CartesianGrid stroke="rgba(148,163,184,.12)" vertical={false} />
                <XAxis dataKey="name" stroke="#94a3b8" />
                <YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,.12)", borderRadius: 8 }} />
                <Area type="monotone" dataKey="value" stroke="#2DE2E6" fill="#2DE2E6" fillOpacity={0.22} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Risks({ report }: { report: BackendReport | null }) {
  const riskRows = report?.risks?.length
    ? report.risks.map((risk) => ({
        type: risk.type,
        level: severityLabel(risk.level),
        text: risk.description,
        advice: risk.mitigation
      }))
    : risks;
  return (
    <section id="risks" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {riskRows.map((risk) => (
        <Card key={risk.type} className="p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">{risk.type}</h3>
            <Badge tone={levelTone(risk.level) as any}>{risk.level}</Badge>
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-400">{risk.text}</p>
          <p className="mt-3 text-sm leading-6 text-cyan-100">{risk.advice}</p>
        </Card>
      ))}
    </section>
  );
}

function AIReport({ report }: { report: BackendReport | null }) {
  const text = report?.report_markdown || reportSections.map(([title, body]) => `## ${title}\n${body}`).join("\n\n");
  const [typed, setTyped] = useState(false);
  useEffect(() => setTyped(false), [report?.task_id]);
  return (
    <Card id="report" className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">AI 立项报告模块</h2>
          <p className="mt-1 text-sm text-slate-400">
            {report?.used_ai
              ? `内容由 ${report.ai_provider || "AI"} 多 Agent 系统基于当前搜索词、竞品数据和各子 Agent 结论生成。`
              : report
                ? "内容已按当前搜索词生成；当前为规则降级结果，支持复制 Markdown、导出 PDF / Word。"
                : "支持编辑、复制 Markdown、导出 PDF / Word、保存到项目空间。"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => navigator.clipboard?.writeText(text)}><Copy className="h-4 w-4" />复制 Markdown</Button>
          <Link href={reportUrlForTask(report?.task_id)}><Button variant="secondary"><FileText className="h-4 w-4" />报告详情</Button></Link>
          <Link href={listingUrlForTask(report?.task_id)}><Button variant="secondary"><Sparkles className="h-4 w-4" />写 Listing</Button></Link>
          <Button><Download className="h-4 w-4" />导出</Button>
        </div>
      </div>
      <motion.div onViewportEnter={() => setTyped(true)} className="mt-5 rounded-lg border border-white/10 bg-black/[0.24] p-4">
        <pre className="whitespace-pre-wrap text-sm leading-7 text-slate-200">{typed ? text : "AI report is ready to generate..."}</pre>
      </motion.div>
    </Card>
  );
}

function DataQualityPanel({
  report,
  onDeepEnrich,
  enriching
}: {
  report: BackendReport | null;
  onDeepEnrich: () => void;
  enriching: boolean;
}) {
  const summary = summarizeDataQuality(report);
  const statusTone = summary.status === "live" ? "green" : summary.status === "partial" ? "orange" : summary.status === "mock" ? "violet" : "red";
  const statusLabel = {
    live: "实时数据完整",
    partial: "实时数据部分缺失",
    mock: "AI 降级 / Mock",
    empty: "未采集到数据"
  }[summary.status];
  const detailText =
    summary.detailPagesOpened === null
      ? "未进入详情页"
      : `${summary.detailPagesReadable}/${summary.detailPagesOpened} 可读`;
  const items = [
    ["竞品数量", `${summary.totalCompetitors}`, "搜索页公开结果"],
    ["BSR 覆盖", `${summary.bsrCoveragePercent}%`, `${summary.bsrCaptured}/${summary.totalCompetitors} 已采集`],
    ["变体覆盖", `${summary.variantCoveragePercent}%`, `${summary.variantCaptured}/${summary.totalCompetitors} 已采集`],
    ["详情页可读", detailText, `${summary.warningCount} 条采集提示`]
  ];

  return (
    <Card className="p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone as any}>数据质量：{statusLabel}</Badge>
            <Badge tone="slate">{summary.recommendedAction}</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            用于判断当前报告是否来自真实公开页面、字段是否完整，以及是否需要继续深度补采。
          </p>
        </div>
        <Button variant={summary.status === "partial" ? "secondary" : "ghost"} onClick={onDeepEnrich} disabled={enriching || summary.status === "live"}>
          <PackageCheck className="h-4 w-4" />
          {enriching ? "补采中" : "补采缺失字段"}
        </Button>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map(([label, value, hint]) => (
          <div key={label} className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
            <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
            <div className="mt-2 text-2xl font-semibold text-white">{value}</div>
            <div className="mt-1 text-xs text-slate-400">{hint}</div>
          </div>
        ))}
      </div>
      {report?.collection_warnings?.length ? (
        <div className="mt-4 grid gap-2">
          {report.collection_warnings.slice(0, 3).map((warning, index) => (
            <div key={`${warning}-${index}`} className="rounded-lg border border-orange-300/15 bg-orange-300/[0.08] px-3 py-2 text-xs leading-5 text-orange-50">
              {warning}
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

export function DashboardPage() {
  const [liveReport, setLiveReport] = useState<BackendReport | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [loadingLive, setLoadingLive] = useState(false);
  const [enrichingDetails, setEnrichingDetails] = useState(false);
  const [searchQuery, setSearchQuery] = useState(task.keyword);
  const [collectionMode, setCollectionMode] = useState<CollectionMode>("fast");
  const rows = useMemo(() => mapBackendCompetitors(liveReport), [liveReport]);
  const isLiveData = isLiveReport(liveReport);
  const activeQuery = liveReport?.query || searchQuery.trim() || task.keyword;
  const amazonSearchUrl = amazonUrlForInput(activeQuery);
  const sourcing1688Url = url1688ForInput(activeQuery, liveReport);

  useEffect(() => {
    const settings = readAgentSettings();
    setCollectionMode(settings.collectionMode);
    const savedQuery = window.localStorage.getItem(LIVE_QUERY_STORAGE_KEY);
    const savedReport = window.localStorage.getItem(LIVE_REPORT_STORAGE_KEY);
    const savedReportVersion = window.localStorage.getItem(LIVE_REPORT_VERSION_KEY);
    const shouldRunPendingSearch = window.localStorage.getItem("apda:pending-live-search") === "1";
    const urlTaskId = new URLSearchParams(window.location.search).get("taskId") || "";
    const savedTaskId = urlTaskId || window.localStorage.getItem("apda:task-id");
    const savedTask = window.localStorage.getItem("apda-task");
    let taskQuery = "";
    if (savedTask) {
      try {
        taskQuery = String((JSON.parse(savedTask) as { query?: string }).query || "");
      } catch {
        window.localStorage.removeItem("apda-task");
      }
    }
    const preferredQuery = savedQuery || taskQuery;
    if (preferredQuery) setSearchQuery(preferredQuery);
    if (savedTaskId) {
      window.localStorage.setItem("apda:task-id", savedTaskId);
      void loadReportByTaskId(savedTaskId);
      return;
    }
    if (savedReport && savedReportVersion === LIVE_REPORT_VERSION) {
      try {
        const parsed = JSON.parse(savedReport) as BackendReport;
        if (!preferredQuery || parsed.query === preferredQuery) {
          setLiveReport(parsed);
          setLiveStatus(
            isLiveReport(parsed)
              ? `已恢复上一次实时搜索：${parsed.query} · ${parsed.competitors.length} 个公开搜索结果`
              : `已恢复 ${parsed.query} 的 AI 降级/mock 报告：${parsed.competitors.length} 个模拟竞品`
          );
        } else {
          window.localStorage.removeItem(LIVE_REPORT_STORAGE_KEY);
        }
      } catch {
        window.localStorage.removeItem(LIVE_REPORT_STORAGE_KEY);
      }
    } else if (savedReport) {
      window.localStorage.removeItem(LIVE_REPORT_STORAGE_KEY);
      window.localStorage.removeItem(LIVE_REPORT_VERSION_KEY);
    }
    if (shouldRunPendingSearch && preferredQuery) {
      window.localStorage.removeItem("apda:pending-live-search");
      void runLiveCollection(preferredQuery);
    }
  }, []);

  async function runLiveCollection(queryOverride?: string, modeOverride?: CollectionMode) {
    const query = (queryOverride || searchQuery).trim();
    if (!query) return;
    setLoadingLive(true);
    setSearchQuery(query);
    window.localStorage.setItem(LIVE_QUERY_STORAGE_KEY, query);
    window.localStorage.removeItem(LIVE_REPORT_STORAGE_KEY);
    window.localStorage.removeItem(LIVE_REPORT_VERSION_KEY);
    const requestedMode = modeOverride || collectionMode;
    setLiveStatus(`正在启动 ${collectionModeLabel(requestedMode)}：${query}`);
    setLiveReport(null);
    try {
      const settings = readAgentSettings();
      const activeCollectionMode = requestedMode || settings.collectionMode;
      const created = await fetch(apiUrl("/api/v1/amazon-agent/tasks"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createAnalysisPayload({
          query,
          marketplace: settings.marketplace || task.marketplace,
          maxResults: settings.maxResults || 10,
          sourceType: detectSourceType(query),
          collectionMode: activeCollectionMode
        }))
      }).then((res) => res.json());
      window.localStorage.setItem("apda:task-id", created.task_id);
      rememberTask({
        task_id: created.task_id,
        query,
        marketplace: settings.marketplace || task.marketplace,
        created_at: new Date().toISOString(),
        status: created.status || "pending",
        export_status: "not_exported"
      });
      let completed = false;
      for (let i = 0; i < 90; i += 1) {
        const status = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${created.task_id}`)).then((res) => res.json());
        const aiLabel = status.current_step ? ` · ${status.current_step}` : "";
        setLiveStatus(`${collectionModeLabel(activeCollectionMode)}：${status.status} · ${status.progress}%${aiLabel}`);
        if (status.status === "completed") {
          completed = true;
          break;
        }
        if (status.status === "failed") throw new Error(status.error || "Live collection failed");
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      if (!completed) throw new Error("DeepSeek 分析仍在进行，请稍后重试查看报告。");
      const report = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${created.task_id}/report`)).then((res) => {
        if (!res.ok) throw new Error(`Report not ready: ${res.status}`);
        return res.json();
      });
      setLiveReport(report);
      rememberTask({
        task_id: report.task_id,
        query: report.query || query,
        marketplace: report.marketplace || task.marketplace,
        created_at: new Date().toISOString(),
        status: "completed",
        score: report.score?.total_score ?? null,
        grade: report.score?.grade ?? null,
        export_status: "not_exported"
      });
      setSearchQuery(report.query || query);
      window.localStorage.setItem(LIVE_QUERY_STORAGE_KEY, report.query || query);
      window.localStorage.setItem(LIVE_REPORT_STORAGE_KEY, JSON.stringify(report));
      window.localStorage.setItem(LIVE_REPORT_VERSION_KEY, LIVE_REPORT_VERSION);
      setLiveStatus(
        isLiveReport(report)
          ? `已载入 ${report.query || query} 的 Playwright 实时数据：${report.competitors.length} 个公开搜索结果`
          : `实时采集未拿到可用公开数据，已载入 ${report.query || query} 的 AI 降级/mock 报告`
      );
    } catch (error) {
      setLiveStatus(error instanceof Error ? error.message : "实时采集失败");
    } finally {
      setLoadingLive(false);
    }
  }

  async function enrichCurrentDetails() {
    const query = activeQuery.trim();
    if (!query) return;
    setEnrichingDetails(true);
    setCollectionMode("deep");
    setLiveStatus(`正在深度补采 BSR / 变体：${query}`);
    try {
      const settings = readAgentSettings();
      const created = await fetch(apiUrl("/api/v1/amazon-agent/tasks"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createDeepEnrichmentPayload({
          query,
          marketplace: liveReport?.marketplace || settings.marketplace || task.marketplace,
          maxResults: liveReport?.competitors.length || settings.maxResults || 10,
          sourceType: detectSourceType(query)
        }))
      }).then((res) => {
        if (!res.ok) throw new Error(`创建深度补采任务失败：${res.status}`);
        return res.json();
      });
      window.localStorage.setItem("apda:task-id", created.task_id);
      rememberTask({
        task_id: created.task_id,
        query,
        marketplace: liveReport?.marketplace || settings.marketplace || task.marketplace,
        created_at: new Date().toISOString(),
        status: created.status || "pending",
        export_status: "not_exported"
      });
      let completed = false;
      for (let i = 0; i < 90; i += 1) {
        const status = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${created.task_id}`)).then((res) => res.json());
        const aiLabel = status.current_step ? ` · ${status.current_step}` : "";
        setLiveStatus(`深度补采 BSR / 变体：${status.status} · ${status.progress}%${aiLabel}`);
        if (status.status === "completed") {
          completed = true;
          break;
        }
        if (status.status === "failed" || status.status === "cancelled") throw new Error(status.error || "深度补采未完成");
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      if (!completed) throw new Error("深度补采仍在进行，请稍后查看历史任务或再次尝试。");
      const report = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${created.task_id}/report`)).then((res) => {
        if (!res.ok) throw new Error(`深度补采报告未就绪：${res.status}`);
        return res.json();
      });
      setLiveReport(report);
      setSearchQuery(report.query || query);
      window.localStorage.setItem(LIVE_QUERY_STORAGE_KEY, report.query || query);
      window.localStorage.setItem(LIVE_REPORT_STORAGE_KEY, JSON.stringify(report));
      window.localStorage.setItem(LIVE_REPORT_VERSION_KEY, LIVE_REPORT_VERSION);
      rememberTask({
        task_id: report.task_id,
        query: report.query || query,
        marketplace: report.marketplace || task.marketplace,
        created_at: new Date().toISOString(),
        status: "completed",
        score: report.score?.total_score ?? null,
        grade: report.score?.grade ?? null,
        export_status: "not_exported"
      });
      const enrichedCount = report.competitors.filter((item: BackendReport["competitors"][number]) => item.bsr || item.variant_count).length;
      setLiveStatus(`深度补采完成：${report.competitors.length} 个竞品，${enrichedCount} 个竞品拿到 BSR 或变体字段。`);
    } catch (error) {
      setLiveStatus(error instanceof Error ? error.message : "深度补采失败");
    } finally {
      setEnrichingDetails(false);
    }
  }

  async function loadReportByTaskId(id: string) {
    setLiveStatus(`正在读取智能体报告：${id}`);
    try {
      const status = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${id}`)).then((res) => {
        if (!res.ok) throw new Error(`任务不存在：${res.status}`);
        return res.json() as Promise<{ status: string; progress?: number; query?: string; current_step?: string }>;
      });
      if (status.status !== "completed") {
        if (status.query) {
          setSearchQuery(status.query);
          window.localStorage.setItem(LIVE_QUERY_STORAGE_KEY, status.query);
        }
        setLiveStatus(`任务 ${id} 还未完成：${status.status} · ${status.progress ?? 0}%${status.current_step ? ` · ${status.current_step}` : ""}`);
        return;
      }
      const report = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${id}/report`)).then((res) => {
        if (!res.ok) throw new Error(`报告还未就绪：${res.status}`);
        return res.json();
      });
      setLiveReport(report);
      setSearchQuery(report.query || task.keyword);
      window.localStorage.setItem("apda:task-id", report.task_id || id);
      window.localStorage.setItem(LIVE_QUERY_STORAGE_KEY, report.query || task.keyword);
      window.localStorage.setItem(LIVE_REPORT_STORAGE_KEY, JSON.stringify(report));
      window.localStorage.setItem(LIVE_REPORT_VERSION_KEY, LIVE_REPORT_VERSION);
      setLiveStatus(`已载入 ${report.query} 的 ${report.ai_provider || "AI"} 智能体报告：评分 ${report.score?.total_score ?? "-"} / 100`);
    } catch (loadError) {
      setLiveStatus(loadError instanceof Error ? loadError.message : "读取智能体报告失败");
    }
  }

  return (
    <PageFrame withSidebar>
      <div className="space-y-5">
        <Card className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap gap-2">
                <Badge tone={isLiveData ? "green" : "cyan"}>{reportSourceLabel(liveReport)}</Badge>
                {liveReport && <Badge tone={liveReport.used_ai ? "violet" : "orange"}>{liveReport.used_ai ? `${liveReport.ai_provider || "AI"} agent` : "Rules fallback"}</Badge>}
              </div>
              <h1 className="mt-3 text-3xl font-semibold text-white">结果看板：{activeQuery}</h1>
              <p className="mt-2 text-slate-400">Marketplace {task.marketplace} · 采集数量 {liveReport?.competitors.length || task.count} · 完成时间 {liveReport?.task_id ? "实时任务 " + liveReport.task_id : task.completedAt}</p>
              {!isLiveData && <p className="mt-2 text-sm text-orange-100">当前不是完整 Playwright 实时数据：可能是默认 mock data，或 Amazon 风控/页面未公开字段后的 AI 降级报告。重新点击实时采集会尝试进入商品主页补抓 BSR。</p>}
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <Button variant="ghost"><Filter className="h-4 w-4" />筛选视图</Button>
              <Button variant="secondary"><ArrowDownUp className="h-4 w-4" />导出数据</Button>
              <Button variant="secondary" onClick={enrichCurrentDetails} disabled={loadingLive || enrichingDetails || !activeQuery.trim()}>
                <PackageCheck className="h-4 w-4" />
                {enrichingDetails ? "补采中" : "深度补采 BSR/变体"}
              </Button>
            </div>
          </div>
          <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_auto_auto_auto_auto]">
            <Field
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="输入想选的品，例如 dog water bottle / portable blender"
              className="h-12"
              onKeyDown={(event) => {
                if (event.key === "Enter" && searchQuery.trim() && !loadingLive) runLiveCollection();
              }}
            />
            <Select value={collectionMode} onChange={(event) => setCollectionMode(event.target.value as CollectionMode)} className="h-12">
              <option value="fast">快速采集</option>
              <option value="deep">深度补采</option>
            </Select>
            <Button onClick={() => runLiveCollection()} disabled={loadingLive || !searchQuery.trim()} className="h-12">
              <PackageCheck className="h-4 w-4" />
              {loadingLive ? "搜索中" : "搜索并实时采集"}
            </Button>
            <a href={amazonSearchUrl} target="_blank" rel="noreferrer">
              <Button variant="ghost" className="h-12 w-full">
                跳转 Amazon
              </Button>
            </a>
            <a href={sourcing1688Url} target="_blank" rel="noreferrer">
              <Button variant="secondary" className="h-12 w-full">
                1688 找供应商
              </Button>
            </a>
          </div>
          {liveStatus && (
            <div className="mt-4 rounded-lg border border-cyanx/25 bg-cyanx/10 p-3 text-sm text-cyan-100">
              {liveStatus}
              {liveReport?.collection_warnings?.length ? <span className="ml-2 text-slate-300">{liveReport.collection_warnings[0]}</span> : null}
              <div className="mt-1 text-xs text-slate-300">
                {collectionModeLabel(collectionMode)} · {collectionModeHint(collectionMode)}
              </div>
              <a className="ml-3 text-white underline decoration-cyan-300/50 underline-offset-4" href={amazonSearchUrl} target="_blank" rel="noreferrer">
                打开 Amazon 搜索页
              </a>
              <a className="ml-3 text-white underline decoration-cyan-300/50 underline-offset-4" href={sourcing1688Url} target="_blank" rel="noreferrer">
                打开 1688 找货源
              </a>
            </div>
          )}
        </Card>
        <DataQualityPanel report={liveReport} onDeepEnrich={enrichCurrentDetails} enriching={enrichingDetails} />
        <Gauge report={liveReport} />
        <AgentCouncil report={liveReport} />
        <MetricCards rows={rows} isLive={isLiveData} painPointCount={liveReport?.pain_points?.length || painPoints.length} />
        <CompetitorTable rows={rows} isLive={isLiveData} />
        <Charts rows={rows} />
        <Insights report={liveReport} />
        <ProfitCalculator rows={rows} />
        <Risks report={liveReport} />
        <AIReport report={liveReport} />
      </div>
    </PageFrame>
  );
}
