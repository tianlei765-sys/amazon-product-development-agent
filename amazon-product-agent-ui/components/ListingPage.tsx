"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, FileText, RefreshCw, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl } from "@/lib/api";

type ListingDraft = {
  task_id: string;
  query: string;
  marketplace: string;
  title: string;
  bullet_points: string[];
  product_description: string;
  search_terms: string;
  backend_keywords: string[];
  aplus_modules: string[];
  image_brief: string[];
  compliance_notes: string[];
  used_ai: boolean;
  ai_provider: string;
};

function markdownFromListing(listing: ListingDraft | null) {
  if (!listing) return "";
  return [
    `# Amazon Listing Draft - ${listing.query}`,
    "",
    `## Title\n${listing.title}`,
    "",
    "## Bullet Points",
    ...listing.bullet_points.map((item, index) => `${index + 1}. ${item}`),
    "",
    `## Product Description\n${listing.product_description}`,
    "",
    `## Search Terms\n${listing.search_terms}`,
    "",
    `## Backend Keywords\n${listing.backend_keywords.join(", ")}`,
    "",
    "## A+ Content Modules",
    ...listing.aplus_modules.map((item) => `- ${item}`),
    "",
    "## Image Brief",
    ...listing.image_brief.map((item) => `- ${item}`),
    "",
    "## Compliance Notes",
    ...listing.compliance_notes.map((item) => `- ${item}`)
  ].join("\n");
}

export function ListingPage() {
  const [taskId, setTaskId] = useState("");
  const [brandName, setBrandName] = useState("Your Brand");
  const [targetAudience, setTargetAudience] = useState("Amazon shoppers");
  const [tone, setTone] = useState("professional");
  const [listing, setListing] = useState<ListingDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const markdown = useMemo(() => markdownFromListing(listing), [listing]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const savedTaskId = params.get("taskId") || localStorage.getItem("apda:task-id") || "";
    setTaskId(savedTaskId);
    if (savedTaskId) localStorage.setItem("apda:task-id", savedTaskId);
    if (savedTaskId) void loadExisting(savedTaskId);
  }, []);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 1800);
  }

  async function loadExisting(id = taskId) {
    if (!id) return;
    setError("");
    try {
      const loaded = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${id}/listing`)).then((res) => {
        if (!res.ok) throw new Error("还没有生成 Listing 草稿");
        return res.json();
      });
      setListing(loaded);
    } catch {
      setListing(null);
    }
  }

  async function generate() {
    if (!taskId) {
      setError("请先完成一次选品分析，再生成 Listing。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await fetch(apiUrl(`/api/v1/amazon-agent/tasks/${taskId}/listing`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_name: brandName,
          target_audience: targetAudience,
          tone,
          language: "en"
        })
      }).then((res) => {
        if (!res.ok) throw new Error(`Listing 生成失败：${res.status}`);
        return res.json();
      });
      setListing(result);
      showToast("Listing 已生成");
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "Listing 生成失败");
    } finally {
      setLoading(false);
    }
  }

  function copy() {
    navigator.clipboard?.writeText(markdown);
    showToast("Listing Markdown 已复制");
  }

  return (
    <PageFrame>
      <div className="grid gap-5 py-6 xl:grid-cols-[360px_1fr]">
        <Card className="h-fit p-5">
          <div className="flex flex-wrap gap-2">
            <Badge tone="violet">Listing Agent</Badge>
            {listing && <Badge tone={listing.used_ai ? "green" : "orange"}>{listing.used_ai ? `${listing.ai_provider} generated` : "Rules fallback"}</Badge>}
          </div>
          <h1 className="mt-3 text-3xl font-semibold text-white">AI 写 Listing</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">基于当前选品报告、竞品数据、痛点和差异化方向生成 Amazon Listing 草稿。</p>

          <div className="mt-5 space-y-3">
            <label className="block">
              <span className="mb-1 block text-sm text-slate-400">品牌名</span>
              <Field value={brandName} onChange={(event) => setBrandName(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-400">目标人群</span>
              <Field value={targetAudience} onChange={(event) => setTargetAudience(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-400">文案语气</span>
              <Select value={tone} onChange={(event) => setTone(event.target.value)}>
                <option value="professional">Professional</option>
                <option value="premium">Premium</option>
                <option value="practical">Practical</option>
                <option value="outdoor">Outdoor</option>
                <option value="giftable">Giftable</option>
              </Select>
            </label>
          </div>

          {error && <div className="mt-4 rounded-lg border border-red-300/25 bg-red-500/10 p-3 text-sm text-red-100">{error}</div>}

          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={generate} disabled={loading || !taskId}>
              <Sparkles className="h-4 w-4" />
              {loading ? "生成中" : "生成 Listing"}
            </Button>
            <Button variant="ghost" onClick={() => loadExisting()}>
              <RefreshCw className="h-4 w-4" />
              读取草稿
            </Button>
            <Button variant="secondary" onClick={copy} disabled={!listing}>
              <Copy className="h-4 w-4" />
              复制
            </Button>
          </div>
        </Card>

        <div className="space-y-5">
          {!listing ? (
            <Card className="grid min-h-[520px] place-items-center p-8 text-center">
              <div>
                <FileText className="mx-auto h-10 w-10 text-cyan-200" />
                <h2 className="mt-4 text-xl font-semibold text-white">等待生成 Listing 草稿</h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">完成选品分析后，点击生成。DeepSeek 会根据当前报告生成标题、五点、描述、Search Terms、A+ 模块和图片 brief。</p>
              </div>
            </Card>
          ) : (
            <>
              <Card className="p-5">
                <div className="text-sm text-slate-400">Title</div>
                <h2 className="mt-2 text-2xl font-semibold leading-9 text-white">{listing.title}</h2>
              </Card>
              <Card className="p-5">
                <h3 className="font-semibold text-white">Bullet Points</h3>
                <div className="mt-4 space-y-3">
                  {listing.bullet_points.map((item, index) => (
                    <div key={item} className="rounded-lg border border-white/10 bg-white/[0.035] p-4 text-sm leading-7 text-slate-200">
                      <span className="mr-2 text-cyan-300">{index + 1}.</span>{item}
                    </div>
                  ))}
                </div>
              </Card>
              <div className="grid gap-5 xl:grid-cols-2">
                <Card className="p-5">
                  <h3 className="font-semibold text-white">Product Description</h3>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-300">{listing.product_description}</p>
                </Card>
                <Card className="p-5">
                  <h3 className="font-semibold text-white">Search Terms</h3>
                  <p className="mt-3 text-sm leading-7 text-slate-300">{listing.search_terms}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {listing.backend_keywords.map((keyword) => <Badge key={keyword} tone="cyan">{keyword}</Badge>)}
                  </div>
                </Card>
              </div>
              <div className="grid gap-5 xl:grid-cols-3">
                {[
                  ["A+ Content", listing.aplus_modules],
                  ["Image Brief", listing.image_brief],
                  ["Compliance Notes", listing.compliance_notes]
                ].map(([title, items]) => (
                  <Card key={title as string} className="p-5">
                    <h3 className="font-semibold text-white">{title as string}</h3>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
                      {(items as string[]).map((item) => <li key={item}>- {item}</li>)}
                    </ul>
                  </Card>
                ))}
              </div>
            </>
          )}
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
