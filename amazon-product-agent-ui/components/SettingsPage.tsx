"use client";

import { useEffect, useState } from "react";
import { Bot, DatabaseZap, Globe2, RefreshCw, Save, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { PageFrame } from "@/components/AppShell";
import { apiUrl, API_BASE_URL } from "@/lib/api";
import { readAgentSettings, SETTINGS_KEY } from "@/lib/settings";

type AgentInfo = {
  name: string;
  version: string;
  mock_data: boolean;
  supported_marketplaces: string[];
  workflow_steps: string[];
};

export function SettingsPage() {
  const [info, setInfo] = useState<AgentInfo | null>(null);
  const [status, setStatus] = useState("正在读取后端配置...");
  const [marketplace, setMarketplace] = useState("US");
  const [maxResults, setMaxResults] = useState("10");
  const [collectionMode, setCollectionMode] = useState("fast");
  const [autoOpenReport, setAutoOpenReport] = useState("yes");

  useEffect(() => {
    const saved = readAgentSettings();
    setMarketplace(saved.marketplace);
    setMaxResults(saved.maxResults);
    setCollectionMode(saved.collectionMode);
    setAutoOpenReport(saved.autoOpenReport);
    void refresh();
  }, []);

  async function refresh() {
    setStatus("正在连接 Amazon Product Development Agent API...");
    try {
      const data = await fetch(apiUrl("/api/v1/amazon-agent")).then((res) => {
        if (!res.ok) throw new Error(`后端接口异常：${res.status}`);
        return res.json() as Promise<AgentInfo>;
      });
      setInfo(data);
      setStatus(`后端在线：${data.name} v${data.version}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "后端连接失败");
    }
  }

  function save() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ marketplace, maxResults, collectionMode, autoOpenReport }));
    setStatus("设置已保存到本地浏览器。后续创建分析可继续接入这些默认值。");
  }

  return (
    <PageFrame>
      <div className="space-y-5 py-6">
        <Card className="p-5">
          <Badge tone="violet">Settings</Badge>
          <h1 className="mt-3 text-3xl font-semibold text-white">系统设置</h1>
          <p className="mt-2 text-slate-400">管理 AI 选品智能体的后端连接、采集偏好、默认站点和本地数据状态。</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="ghost" onClick={refresh}><RefreshCw className="h-4 w-4" />刷新状态</Button>
            <Button variant="secondary" onClick={save}><Save className="h-4 w-4" />保存设置</Button>
          </div>
          <div className="mt-4 rounded-lg border border-cyanx/25 bg-cyanx/10 p-3 text-sm text-cyan-100">{status}</div>
        </Card>

        <section className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5">
            <Globe2 className="h-5 w-5 text-cyan-200" />
            <h2 className="mt-3 text-lg font-semibold text-white">后端连接</h2>
            <p className="mt-2 break-all text-sm leading-6 text-slate-400">{API_BASE_URL}</p>
            <div className="mt-3"><Badge tone={info ? "green" : "red"}>{info ? "Online" : "Offline"}</Badge></div>
          </Card>
          <Card className="p-5">
            <Bot className="h-5 w-5 text-violet-200" />
            <h2 className="mt-3 text-lg font-semibold text-white">AI 智能体</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">DeepSeek 接口由后端环境变量管理，前端不会保存 API Key。当前采用市场、评论、利润、风险、Listing 与协调 Agent 协作。</p>
            <div className="mt-3"><Badge tone="violet">DeepSeek Multi-Agent / Rules fallback</Badge></div>
          </Card>
          <Card className="p-5">
            <DatabaseZap className="h-5 w-5 text-orange-200" />
            <h2 className="mt-3 text-lg font-semibold text-white">实时采集</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">深度模式会进入商品主页补抓 BSR 和变体，速度会比搜索页采集慢。</p>
            <div className="mt-3"><Badge tone="orange">Playwright</Badge></div>
          </Card>
        </section>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-cyan-200" />
            <h2 className="text-xl font-semibold text-white">默认分析偏好</h2>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="text-sm text-slate-400">
              默认 Marketplace
              <Select value={marketplace} onChange={(event) => setMarketplace(event.target.value)} className="mt-2">
                {(info?.supported_marketplaces || ["US", "UK", "DE", "JP"]).map((site) => <option key={site}>{site}</option>)}
              </Select>
            </label>
            <label className="text-sm text-slate-400">
              默认采集数量
              <Select value={maxResults} onChange={(event) => setMaxResults(event.target.value)} className="mt-2">
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="30">30</option>
              </Select>
            </label>
            <label className="text-sm text-slate-400">
              采集模式
              <Select value={collectionMode} onChange={(event) => setCollectionMode(event.target.value)} className="mt-2">
                <option value="fast">快速模式：只抓搜索页</option>
                <option value="deep">深度模式：进入商品主页补 BSR</option>
              </Select>
            </label>
            <label className="text-sm text-slate-400">
              完成后行为
              <Select value={autoOpenReport} onChange={(event) => setAutoOpenReport(event.target.value)} className="mt-2">
                <option value="yes">显示查看结果按钮</option>
                <option value="no">停留在任务进度页</option>
              </Select>
            </label>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-200" />
            <h2 className="text-xl font-semibold text-white">数据说明</h2>
          </div>
          <div className="mt-4 grid gap-3 text-sm leading-6 text-slate-400 md:grid-cols-2">
            <p>历史任务、报告、导出状态和 Listing 草稿会写入本地持久化状态文件，并同步一份到浏览器 localStorage 作为前端兜底。</p>
            <p>Amazon 实时采集只读取公开页面，不绕过验证码、登录、付费墙或平台风控。被拦截时系统会明确标记为 mock/fallback。</p>
          </div>
        </Card>
      </div>
    </PageFrame>
  );
}
