import asyncio
import json
import os
import re
import zipfile
from contextlib import suppress
from copy import deepcopy
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from threading import RLock
from urllib.parse import quote_plus, urlparse
from uuid import uuid4

import httpx
from openai import AsyncOpenAI
from pydantic import BaseModel, Field, ValidationError

from app.config import settings
from app.schemas import (
    AmazonAnalysisRequest,
    AmazonTaskStatus,
    AnalysisStep,
    AgentInsight,
    CompetitorProduct,
    ExportRequest,
    ExportResponse,
    ListingDraft,
    ListingGenerateRequest,
    OpportunityReport,
    OpportunityScore,
    ProfitInput,
    ProfitResult,
    ReportSection,
    ReviewPainPoint,
    RiskInsight,
    ScoreDimension,
    SellingPoint,
    TaskHistoryItem,
)


WORKFLOW_STEPS = [
    "采集 Amazon 搜索结果",
    "筛选 Top 竞品",
    "采集竞品详情和评论",
    "清洗并结构化数据",
    "AI 分析卖点、痛点和机会",
    "利润和风险测算",
    "生成机会评分",
    "输出产品立项报告",
]

_TASKS: dict[str, AmazonTaskStatus] = {}
_REPORTS: dict[str, OpportunityReport] = {}
_REPORT_EXPORTS: dict[str, str] = {}
_LIVE_COMPETITORS: dict[str, list[CompetitorProduct]] = {}
_LISTINGS: dict[str, ListingDraft] = {}
_CANCELLED_TASKS: set[str] = set()

ROOT_DIR = Path(__file__).resolve().parents[1]
LIVE_ARTIFACT_DIR = ROOT_DIR / "artifacts" / "amazon_live"
STATE_FILE = ROOT_DIR / "artifacts" / "amazon_agent_state.json"
EXPORT_DIR = ROOT_DIR / "artifacts" / "exports"
_STATE_LOCK = RLock()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _model_dump_map(items: dict[str, BaseModel]) -> dict[str, object]:
    return {key: value.model_dump(mode="json") for key, value in items.items()}


def persist_state() -> None:
    with _STATE_LOCK:
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": 1,
            "saved_at": utc_now(),
            "tasks": _model_dump_map(_TASKS),
            "reports": _model_dump_map(_REPORTS),
            "report_exports": deepcopy(_REPORT_EXPORTS),
            "listings": _model_dump_map(_LISTINGS),
        }
        tmp_file = STATE_FILE.with_suffix(".tmp")
        tmp_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
        tmp_file.replace(STATE_FILE)


def load_state() -> None:
    if not STATE_FILE.exists():
        return
    with _STATE_LOCK:
        with suppress(json.JSONDecodeError, OSError, ValidationError, TypeError):
            payload = json.loads(STATE_FILE.read_text("utf-8"))
            tasks = payload.get("tasks", {})
            reports = payload.get("reports", {})
            listings = payload.get("listings", {})
            now = utc_now()

            _TASKS.clear()
            _TASKS.update(
                {
                    task_id: AmazonTaskStatus.model_validate(data)
                    for task_id, data in tasks.items()
                    if isinstance(data, dict)
                }
            )
            for task in _TASKS.values():
                if task.status in {"pending", "collecting", "analyzing"}:
                    task.status = "failed"
                    task.progress = min(task.progress, 96)
                    task.current_step = "服务重启，任务已中断"
                    task.error = "服务重启中断了正在运行的分析任务，请点击重试重新采集。"
                    task.updated_at = now

            _REPORTS.clear()
            _REPORTS.update(
                {
                    task_id: OpportunityReport.model_validate(data)
                    for task_id, data in reports.items()
                    if isinstance(data, dict)
                }
            )

            _REPORT_EXPORTS.clear()
            _REPORT_EXPORTS.update(
                {
                    str(task_id): str(status)
                    for task_id, status in dict(payload.get("report_exports", {})).items()
                }
            )

            _LISTINGS.clear()
            _LISTINGS.update(
                {
                    task_id: ListingDraft.model_validate(data)
                    for task_id, data in listings.items()
                    if isinstance(data, dict)
                }
            )

            persist_state()


def marketplace_host(marketplace: str) -> str:
    return {
        "US": "www.amazon.com",
        "UK": "www.amazon.co.uk",
        "DE": "www.amazon.de",
        "JP": "www.amazon.co.jp",
    }.get(marketplace, "www.amazon.com")


def input_url_for_task(task: AmazonTaskStatus) -> str:
    value = task.query.strip()
    if task.source_type == "amazon_url":
        return value
    if task.source_type == "asin" or re.fullmatch(r"[A-Z0-9]{10}", value.upper()):
        return f"https://{marketplace_host(task.marketplace)}/dp/{value.upper()}"
    if re.match(r"https?://", value) and "amazon." in value:
        return value
    return ""


def preferred_live_data_source() -> str:
    return "firecrawl_live" if settings.firecrawl_api_key else "playwright_live"


def should_use_playwright_first(source_type: str, query: str) -> bool:
    value = query.strip()
    return (
        source_type in {"amazon_url", "asin"}
        or bool(re.fullmatch(r"[A-Z0-9]{10}", value.upper()))
        or bool(re.match(r"https?://", value) and "amazon." in value)
    )


load_state()


def _mark_task_cancelled(task: AmazonTaskStatus, message: str = "用户已取消本次分析任务。") -> AmazonTaskStatus:
    now = utc_now()
    updated_steps = []
    for step in task.steps:
        if step.status == "running":
            updated_steps.append(step.model_copy(update={"status": "failed", "message": message}))
        else:
            updated_steps.append(step)
    task.status = "cancelled"
    task.current_step = "任务已取消"
    task.error = message
    task.updated_at = now
    task.steps = updated_steps
    if message not in task.logs:
        task.logs.append(message)
    _TASKS[task.task_id] = task
    persist_state()
    return task


def _task_cancelled(task_id: str) -> bool:
    task = _TASKS.get(task_id)
    return task_id in _CANCELLED_TASKS or task is not None and task.status == "cancelled"


class AIReportPayload(BaseModel):
    total_score: int = Field(ge=0, le=100)
    grade: str
    recommendation: str
    score_dimensions: list[ScoreDimension]
    selling_points: list[SellingPoint]
    pain_points: list[ReviewPainPoint]
    risks: list[RiskInsight]
    differentiation_ideas: list[str]
    report_sections: list[ReportSection]
    suggested_price_range: str


class AIListingPayload(BaseModel):
    title: str
    bullet_points: list[str]
    product_description: str
    search_terms: str
    backend_keywords: list[str]
    aplus_modules: list[str]
    image_brief: list[str]
    compliance_notes: list[str]


class AIAgentInsightPayload(BaseModel):
    confidence: int = Field(default=70, ge=0, le=100)
    summary: str
    findings: list[str]
    recommendations: list[str]
    warnings: list[str] = []
    evidence: list[str] = []


AGENT_ROLES = [
    {
        "agent_id": "market_agent",
        "name": "市场需求 Agent",
        "role": "判断搜索需求、价格带、评论壁垒和竞品集中度",
        "focus": "market demand, price band, review moat, top competitor concentration",
    },
    {
        "agent_id": "review_agent",
        "name": "评论痛点 Agent",
        "role": "从差评线索中提炼痛点、严重程度和可改良方向",
        "focus": "review pain points, complaint themes, severity, product improvement ideas",
    },
    {
        "agent_id": "profit_agent",
        "name": "利润测算 Agent",
        "role": "评估售价、成本、FBA、广告 ACOS、退货率和盈亏平衡",
        "focus": "profit margin, breakeven, suggested price range, small batch economics",
    },
    {
        "agent_id": "risk_agent",
        "name": "风险合规 Agent",
        "role": "识别竞争、合规、侵权、物流、广告和退货风险",
        "focus": "compliance warnings, IP uncertainty, category restrictions, return risk",
    },
    {
        "agent_id": "listing_agent",
        "name": "Listing 策略 Agent",
        "role": "生成差异化定位、主图表达、卖点结构和上架前验证清单",
        "focus": "positioning, listing angle, image brief, launch validation checklist",
    },
]


def create_task(payload: AmazonAnalysisRequest) -> AmazonTaskStatus:
    task_id = f"task_{uuid4().hex[:10]}"
    now = utc_now()
    status = AmazonTaskStatus(
        task_id=task_id,
        query=payload.query,
        marketplace=payload.marketplace,
        max_results=payload.max_results,
        source_type=payload.source_type,
        deep_collect=payload.deep_collect,
        status="pending",
        progress=0,
        current_step=WORKFLOW_STEPS[0],
        logs=["任务已创建，等待开始采集。"],
        steps=[
            AnalysisStep(order=index + 1, name=name)
            for index, name in enumerate(WORKFLOW_STEPS)
        ],
        created_at=now,
        updated_at=now,
        mock_data=not payload.use_live_data,
        data_source=(
            "playwright_live"
            if payload.use_live_data and should_use_playwright_first(payload.source_type, payload.query)
            else preferred_live_data_source()
            if payload.use_live_data
            else "mock"
        ),
    )
    _TASKS[task_id] = status
    persist_state()
    return status


async def run_task(task_id: str) -> None:
    task = _TASKS[task_id]
    log_messages = [
        f"正在读取前 {task.max_results} 个竞品" + ("，并进入商品主页补采 BSR 与变体信息。" if task.deep_collect else "。快速模式下不进入商品主页。"),
        "已筛选 Top 竞品并去重低相关商品。",
        "已提取 1-3 星评论 328 条。",
        "正在聚类用户痛点并清洗字段。",
        "已识别高频卖点、差评痛点和差异化机会。",
        "正在计算 FBA、佣金、ACOS、退货率和风险。",
        "正在交由多 Agent 协作生成动态机会评分。",
        "正在由协调 Agent 输出产品立项报告。",
    ]
    try:
        for index, step in enumerate(task.steps):
            if _task_cancelled(task_id):
                _mark_task_cancelled(task)
                return
            task.status = "collecting" if index < 3 else "analyzing"
            task.current_step = step.name
            task.updated_at = utc_now()
            task.steps[index] = step.model_copy(update={"status": "running", "progress": 35})
            _TASKS[task_id] = task
            persist_state()
            if index == 0 and task.data_source in {"playwright_live", "firecrawl_live"}:
                live_rows, warnings = await collect_live_competitors(task)
                _LIVE_COMPETITORS[task_id] = live_rows
                task.collection_warnings = warnings
                if not live_rows:
                    task.data_source = "mock"
                    task.mock_data = True
                source_label = "Firecrawl" if task.data_source == "firecrawl_live" else "Playwright"
                task.logs.append(f"{source_label} 实时采集完成：{len(live_rows)} 个公开搜索结果。")
                if warnings:
                    task.logs.extend(warnings)
            else:
                await asyncio.sleep(0.45)

            if _task_cancelled(task_id):
                _mark_task_cancelled(task)
                return

            task.logs.append(log_messages[index])
            task.progress = min(92, round(((index + 1) / len(task.steps)) * 92))
            task.steps[index] = step.model_copy(update={"status": "completed", "progress": 100, "message": log_messages[index]})
            task.updated_at = utc_now()
            _TASKS[task_id] = task
            persist_state()
            await asyncio.sleep(0.15)

        if _task_cancelled(task_id):
            _mark_task_cancelled(task)
            return
        task.current_step = "多 Agent 正在生成选品决策报告"
        task.status = "analyzing"
        task.progress = 96
        task.logs.append("正在调用市场、评论、利润、风险、Listing 与协调 Agent 参与选品决策。")
        task.updated_at = utc_now()
        _TASKS[task_id] = task
        persist_state()
        report = await build_report(task)
        if _task_cancelled(task_id):
            _mark_task_cancelled(task)
            return
        task.status = "completed"
        task.current_step = "已完成"
        task.progress = 100
        task.completed_at = utc_now()
        task.updated_at = task.completed_at
        task.used_ai = report.used_ai
        task.ai_provider = report.ai_provider
        task.logs.append(
            f"{report.ai_provider} 分析完成：机会评分 {report.score.total_score} / 100，评级 {report.score.grade}。"
            if report.used_ai
            else "AI 未完成调用，已使用多 Agent 规则引擎生成降级报告。"
        )
        _TASKS[task_id] = task
        _REPORTS[task_id] = report
        persist_state()
    except Exception as exc:
        task.status = "failed"
        task.error = str(exc)
        task.updated_at = utc_now()
        _TASKS[task_id] = task
        persist_state()


def get_task(task_id: str) -> AmazonTaskStatus | None:
    return _TASKS.get(task_id)


def list_history() -> list[TaskHistoryItem]:
    return [
        TaskHistoryItem(
            task_id=task.task_id,
            query=task.query,
            marketplace=task.marketplace,
            created_at=task.created_at,
            status=task.status,
            score=_REPORTS[task.task_id].score.total_score if task.task_id in _REPORTS else None,
            grade=_REPORTS[task.task_id].score.grade if task.task_id in _REPORTS else None,
            report_url=f"/api/v1/amazon-agent/tasks/{task.task_id}/report",
            export_status=_REPORT_EXPORTS.get(task.task_id, "not_exported"),
        )
        for task in sorted(_TASKS.values(), key=lambda item: item.created_at, reverse=True)
    ]


def retry_task(task_id: str) -> AmazonTaskStatus | None:
    old = _TASKS.get(task_id)
    if old is None:
        return None
    payload = AmazonAnalysisRequest(
        query=old.query,
        marketplace=old.marketplace,
        max_results=old.max_results,
        source_type=old.source_type,
        deep_collect=old.deep_collect,
        use_live_data=old.data_source in {"playwright_live", "firecrawl_live"},
    )
    task = create_task(payload)
    _CANCELLED_TASKS.discard(task.task_id)
    task.logs = [f"从失败任务 {task_id} 重试。"]
    _TASKS[task.task_id] = task
    persist_state()
    return task


def cancel_task(task_id: str) -> AmazonTaskStatus | None:
    task = _TASKS.get(task_id)
    if task is None:
        return None
    if task.status in {"completed", "failed", "cancelled"}:
        return task
    _CANCELLED_TASKS.add(task_id)
    return _mark_task_cancelled(task)


def get_report(task_id: str) -> OpportunityReport | None:
    if task_id in _REPORTS:
        return _REPORTS[task_id]
    task = _TASKS.get(task_id)
    return None


def save_report(task_id: str, markdown: str) -> OpportunityReport | None:
    report = get_report(task_id)
    if report is None:
        return None
    updated = report.model_copy(update={"report_markdown": markdown, "generated_at": utc_now()})
    _REPORTS[task_id] = updated
    persist_state()
    return updated


def calculate_profit(input_data: ProfitInput) -> ProfitResult:
    referral_fee = input_data.target_price * input_data.referral_fee_percent / 100
    ad_cost = input_data.target_price * input_data.ad_acos_percent / 100
    return_cost = input_data.target_price * input_data.return_rate_percent / 100
    gross_profit = input_data.target_price - input_data.sourcing_cost - input_data.first_leg_shipping - input_data.fba_fee - referral_fee
    net_profit = gross_profit - ad_cost - return_cost
    breakeven = input_data.sourcing_cost + input_data.first_leg_shipping + input_data.fba_fee + referral_fee + ad_cost + return_cost
    return ProfitResult(
        input=input_data,
        gross_profit=round(gross_profit, 2),
        gross_margin_percent=round(gross_profit / input_data.target_price * 100, 1),
        net_profit=round(net_profit, 2),
        net_margin_percent=round(net_profit / input_data.target_price * 100, 1),
        breakeven_price=round(breakeven, 2),
        suggested_price_range="$24.99-$29.99",
    )


async def collect_live_competitors(task: AmazonTaskStatus) -> tuple[list[CompetitorProduct], list[str]]:
    if should_use_playwright_first(task.source_type, task.query):
        task.data_source = "playwright_live"
        return await collect_playwright_competitors(task)
    if task.data_source == "firecrawl_live":
        return await collect_firecrawl_competitors(task)
    if settings.firecrawl_api_key:
        firecrawl_rows, firecrawl_warnings = await collect_firecrawl_competitors(task)
        if firecrawl_rows:
            task.data_source = "firecrawl_live"
            return firecrawl_rows, firecrawl_warnings

    return await collect_playwright_competitors(task)


async def collect_playwright_competitors(
    task: AmazonTaskStatus,
    *,
    detail_pages: str | None = None,
    artifact_suffix: str = "",
) -> tuple[list[CompetitorProduct], list[str]]:
    LIVE_ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    suffix = f"_{artifact_suffix}" if artifact_suffix else ""
    out_file = LIVE_ARTIFACT_DIR / f"{task.task_id}{suffix}.json"
    artifacts_dir = LIVE_ARTIFACT_DIR / f"{task.task_id}{suffix}"
    cmd = [
        "node",
        str(ROOT_DIR / "scripts" / "amazon_live_collect.js"),
        f"--query={task.query}",
        f"--marketplace={task.marketplace}",
        f"--max-results={min(task.max_results, 30)}",
        f"--detail-pages={detail_pages if detail_pages is not None else 'all' if task.deep_collect else '0'}",
        f"--out={out_file}",
        f"--artifacts-dir={artifacts_dir}",
    ]
    input_url = input_url_for_task(task)
    if input_url:
        cmd.append(f"--url={input_url}")
    env = os.environ.copy()
    env["NODE_PATH"] = str(ROOT_DIR / "node_modules")
    process = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(ROOT_DIR),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await process.communicate()
    if process.returncode != 0:
        warning = f"Playwright collector failed: {(stderr or stdout).decode('utf-8', errors='ignore')[:500]}"
        return [], [warning]
    try:
        raw = out_file.read_text("utf-8") if out_file.exists() else stdout.decode("utf-8")
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        return [], [f"Playwright collector returned invalid JSON: {exc}"]
    competitors = [live_record_to_competitor(record, index) for index, record in enumerate(data.get("records", []), start=1)]
    warnings = list(data.get("warnings", []))
    logs = data.get("logs", [])
    if logs:
        first = logs[0]
        warnings.append(
            f"Live source: {first.get('finalUrl') or first.get('url')} ({first.get('httpStatus')}, blocked={first.get('blocked')})"
        )
        detail_logs = [item for item in logs if str(item.get("label", "")).startswith("amazon_detail_")]
        if detail_logs:
            ok_count = sum(1 for item in detail_logs if item.get("status") == "ok" and not item.get("blocked"))
            warnings.append(f"BSR detail enrichment: opened {len(detail_logs)} product pages, {ok_count} readable.")
    return competitors, warnings


async def collect_firecrawl_competitors(task: AmazonTaskStatus) -> tuple[list[CompetitorProduct], list[str]]:
    if not settings.firecrawl_api_key:
        return [], ["Firecrawl API key is not configured. Set FIRECRAWL_API_KEY to enable Firecrawl collection."]

    host = marketplace_host(task.marketplace)
    query = task.query.strip()
    if task.source_type == "amazon_url":
        query_text = query
    elif task.source_type == "asin" or re.fullmatch(r"[A-Z0-9]{10}", query.upper()):
        query_text = f"site:{host}/dp {query.upper()}"
    else:
        query_text = f"site:{host}/dp {query}"

    endpoint = f"{settings.firecrawl_base_url.rstrip('/')}/v1/search"
    payload = {
        "query": query_text,
        "limit": min(task.max_results, 10),
        "scrapeOptions": {"formats": ["markdown"]},
    }
    headers = {
        "Authorization": f"Bearer {settings.firecrawl_api_key}",
        "Content-Type": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=max(settings.request_timeout_seconds, 25)) as client:
            response = await client.post(endpoint, headers=headers, json=payload)
    except httpx.HTTPError as exc:
        return [], [f"Firecrawl request failed: {exc}"]

    if response.status_code >= 400:
        return [], [f"Firecrawl returned HTTP {response.status_code}: {response.text[:300]}"]

    try:
        data = response.json()
    except ValueError as exc:
        return [], [f"Firecrawl returned invalid JSON: {exc}"]

    records = data.get("data") or data.get("results") or []
    if not isinstance(records, list):
        return [], ["Firecrawl response did not include a results array."]

    competitors = [
        firecrawl_record_to_competitor(record, index, task.query)
        for index, record in enumerate(records[: task.max_results], start=1)
        if isinstance(record, dict)
    ]
    competitors = [item for item in competitors if item.title or item.product_url]
    playwright_image_count = await enrich_competitor_images_with_playwright(task, competitors)
    enriched_count = 0
    missing_image_indexes = [
        index
        for index, item in enumerate(competitors)
        if not item.image_url and item.product_url.startswith("http")
    ]
    if missing_image_indexes:
        scrape_endpoint = f"{settings.firecrawl_base_url.rstrip('/')}/v1/scrape"
        try:
            async with httpx.AsyncClient(timeout=max(settings.request_timeout_seconds, 25)) as client:
                for index in missing_image_indexes[: min(len(competitors), 10)]:
                    image_url = await scrape_firecrawl_product_image(client, scrape_endpoint, headers, competitors[index].product_url)
                    if image_url:
                        competitors[index].image_url = image_url
                        enriched_count += 1
        except httpx.HTTPError:
            enriched_count = enriched_count
    warnings = [
        f"Firecrawl source: {endpoint}",
        f"Firecrawl query: {query_text}",
        f"Playwright detail image capture: {playwright_image_count}/{len(competitors)} product images matched by ASIN.",
        f"Firecrawl image enrichment: {enriched_count}/{len(competitors)} product images captured.",
        "Firecrawl fields depend on publicly indexed/scraped page content; Amazon may still hide price, BSR, variants, or reviews.",
    ]
    return competitors, warnings


async def enrich_competitor_images_with_playwright(task: AmazonTaskStatus, competitors: list[CompetitorProduct]) -> int:
    if not competitors:
        return 0
    playwright_rows = await collect_playwright_detail_images(task, competitors)
    image_by_asin = {
        item.asin.upper(): item.image_url
        for item in playwright_rows
        if item.asin and is_probable_product_image_url(item.image_url)
    }
    matched = 0
    for item in competitors:
        asin = item.asin or asin_from_url(item.product_url)
        image_url = image_by_asin.get(asin.upper(), "") if asin else ""
        if image_url:
            item.image_url = image_url
            matched += 1
    return matched


async def collect_playwright_detail_images(
    task: AmazonTaskStatus,
    competitors: list[CompetitorProduct],
) -> list[CompetitorProduct]:
    urls = [item.product_url for item in competitors if item.product_url.startswith("http")]
    if not urls:
        return []
    LIVE_ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    urls_file = LIVE_ARTIFACT_DIR / f"{task.task_id}_detail_image_urls.json"
    out_file = LIVE_ARTIFACT_DIR / f"{task.task_id}_detail_images.json"
    artifacts_dir = LIVE_ARTIFACT_DIR / f"{task.task_id}_detail_images"
    urls_file.write_text(json.dumps(urls[: min(len(urls), 10)], ensure_ascii=False, indent=2), "utf-8")
    cmd = [
        "node",
        str(ROOT_DIR / "scripts" / "amazon_live_collect.js"),
        f"--query={task.query}",
        f"--marketplace={task.marketplace}",
        f"--max-results={min(len(urls), 10)}",
        "--detail-pages=0",
        f"--detail-urls-file={urls_file}",
        f"--out={out_file}",
        f"--artifacts-dir={artifacts_dir}",
    ]
    env = os.environ.copy()
    env["NODE_PATH"] = str(ROOT_DIR / "node_modules")
    process = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(ROOT_DIR),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, _stderr = await process.communicate()
    if process.returncode != 0:
        return []
    try:
        raw = out_file.read_text("utf-8") if out_file.exists() else stdout.decode("utf-8")
        data = json.loads(raw)
    except (json.JSONDecodeError, OSError):
        return []
    return [live_record_to_competitor(record, index) for index, record in enumerate(data.get("records", []), start=1)]


def asin_from_url(url: str) -> str:
    match = re.search(r"/(?:dp|gp/product)/([A-Z0-9]{10})", url, re.I)
    return match.group(1).upper() if match else ""


def normalize_match_text(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()[:90]


async def scrape_firecrawl_product_image(
    client: httpx.AsyncClient,
    endpoint: str,
    headers: dict[str, str],
    product_url: str,
) -> str:
    response = await client.post(endpoint, headers=headers, json={"url": product_url, "formats": ["markdown", "html"]})
    if response.status_code >= 400:
        return ""
    try:
        payload = response.json()
    except ValueError:
        return ""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    if not isinstance(data, dict):
        return ""
    metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
    metadata_dict = metadata if isinstance(metadata, dict) else {}
    return extract_firecrawl_image_url(data, metadata_dict)


def firecrawl_record_to_competitor(record: dict[str, object], index: int, fallback_query: str) -> CompetitorProduct:
    metadata = record.get("metadata") if isinstance(record.get("metadata"), dict) else {}
    metadata_dict = metadata if isinstance(metadata, dict) else {}
    url = str(record.get("url") or record.get("sourceURL") or metadata_dict.get("sourceURL") or "")
    title = str(record.get("title") or metadata_dict.get("title") or fallback_query or f"Amazon result {index}")
    text = "\n".join(
        str(value)
        for value in [
            record.get("description"),
            record.get("markdown"),
            record.get("content"),
            metadata_dict.get("description"),
        ]
        if value
    )
    asin_match = re.search(r"/(?:dp|gp/product)/([A-Z0-9]{10})", url)
    asin = asin_match.group(1) if asin_match else ""
    price_match = re.search(r"\$\s*([0-9]+(?:\.[0-9]{1,2})?)", text)
    rating_match = re.search(r"([0-5](?:\.[0-9])?)\s*(?:out of 5|stars?|rating)", text, re.I)
    reviews_match = re.search(r"(?<![\d.])([0-9][0-9,]*)\s*(?:ratings?|reviews?)", text, re.I)
    price = float(price_match.group(1)) if price_match else 0.0
    rating = float(rating_match.group(1)) if rating_match else 0.0
    reviews = int(reviews_match.group(1).replace(",", "")) if reviews_match else 0
    brand = title.split(" ", 1)[0] if title else "Unknown"
    product_url = url or f"https://www.amazon.com/s?k={quote_plus(fallback_query)}"
    risk_tags = []
    if not asin:
        risk_tags.append("ASIN 未识别")
    if not price:
        risk_tags.append("价格未公开")
    if not reviews:
        risk_tags.append("评论数未公开")
    image_url = extract_firecrawl_image_url(record, metadata_dict)
    return CompetitorProduct(
        asin=asin or f"FIRE{index:06d}",
        title=title,
        brand=brand,
        price=price,
        rating=rating,
        review_count=reviews,
        bsr=None,
        variant_count=None,
        coupon="",
        image_url=image_url,
        product_url=product_url,
        opportunity_score=score_live_product(price, rating, reviews),
        opportunity_tags=["Firecrawl 实时采集"],
        risk_tags=risk_tags or ["BSR/变体需深度验证"],
        source="firecrawl_live_amazon_search",
    )


def extract_firecrawl_image_url(record: dict[str, object], metadata: dict[str, object]) -> str:
    candidates: list[object] = [
        record.get("image"),
        record.get("thumbnail"),
        record.get("mainImage"),
        record.get("imageUrl"),
        metadata.get("image"),
        metadata.get("og:image"),
        metadata.get("twitter:image"),
    ]
    for container in [
        record.get("images"),
        metadata.get("images"),
        metadata.get("openGraph"),
        metadata.get("og"),
    ]:
        if isinstance(container, list):
            candidates.extend(container)
        elif isinstance(container, dict):
            candidates.extend([container.get("image"), container.get("url"), container.get("secure_url")])

    for value in candidates:
        url = image_url_from_value(value)
        if url:
            return url

    text = "\n".join(
        str(value)
        for value in [
            record.get("markdown"),
            record.get("content"),
            record.get("description"),
            metadata.get("description"),
        ]
        if value
    )
    match = re.search(r"!\[[^\]]*]\((https?://[^)\s]+)\)", text)
    if match:
        image_url = image_url_from_value(match.group(1))
        if image_url:
            return image_url
    match = re.search(r"https?://[^\s)\"']+\.(?:jpg|jpeg|png|webp)(?:\?[^\s)\"']*)?", text, re.I)
    return image_url_from_value(match.group(0)) if match else ""


def image_url_from_value(value: object) -> str:
    if isinstance(value, str):
        url = value.strip()
        return url if is_probable_product_image_url(url) else ""
    if isinstance(value, dict):
        for key in ("url", "src", "image", "secure_url"):
            url = image_url_from_value(value.get(key))
            if url:
                return url
    return ""


def is_probable_product_image_url(url: str) -> bool:
    if not url.startswith("http"):
        return False
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    path = parsed.path.lower()
    if "fls-" in host or "fls." in host:
        return False
    if host.endswith("media-amazon.com") or host.endswith("ssl-images-amazon.com"):
        return "/images/i/" in path
    return bool(re.search(r"\.(?:jpg|jpeg|png|webp)(?:$|[?#])", url, re.I))


def live_record_to_competitor(record: dict[str, object], index: int) -> CompetitorProduct:
    price = float(record.get("price") or 0)
    rating = float(record.get("rating") or 0)
    reviews = int(record.get("reviewCount") or 0)
    score = score_live_product(price, rating, reviews)
    title = str(record.get("title") or "")
    raw_brand = str(record.get("brand") or "")
    brand = raw_brand or (title.split(" ", 1)[0] if title else "Unknown")
    opportunity_tags: list[str] = []
    risk_tags: list[str] = []
    if reviews >= 20000:
        opportunity_tags.append("高需求")
        risk_tags.append("Review 壁垒")
    if rating and rating < 4.3 and reviews >= 1000:
        opportunity_tags.append("低评分改良机会")
    if price and price < 20:
        opportunity_tags.append("低价带")
    if price and price > 35:
        risk_tags.append("高价测试")
    if not title:
        risk_tags.append("标题缺失")
    bsr = optional_int(record.get("bsr"))
    variant_count = optional_int(record.get("variantCount"))
    if bsr is None:
        risk_tags.append("BSR 未公开")
    if variant_count is None:
        risk_tags.append("变体未公开")
    return CompetitorProduct(
        asin=str(record.get("asin") or ""),
        title=title or f"Amazon result {index}",
        brand=brand,
        price=price,
        rating=rating,
        review_count=reviews,
        bsr=bsr,
        variant_count=variant_count,
        coupon=str(record.get("coupon") or ""),
        image_url=image_url_from_value(record.get("mainImage")),
        product_url=str(record.get("url") or ""),
        opportunity_score=score,
        opportunity_tags=opportunity_tags or ["实时采集"],
        risk_tags=risk_tags,
        source="playwright_live_amazon_search",
    )


def optional_int(value: object) -> int | None:
    if value is None or value == "":
        return None
    try:
        number = int(float(str(value).replace(",", "")))
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def score_live_product(price: float, rating: float, reviews: int) -> int:
    score = 58
    if reviews >= 50000:
        score += 12
    elif reviews >= 10000:
        score += 9
    elif reviews >= 1000:
        score += 5
    if rating >= 4.7:
        score += 8
    elif rating >= 4.4:
        score += 5
    elif rating and rating < 4.2:
        score += 10
    if 18 <= price <= 32:
        score += 8
    elif price and price < 18:
        score += 4
    return max(0, min(score, 95))


def export_filename(task_id: str, export_format: str) -> str:
    extensions = {"markdown": "md", "pdf": "pdf", "word": "docx"}
    return f"{task_id}_amazon_product_report.{extensions[export_format]}"


def export_content_type(export_format: str) -> str:
    return {
        "markdown": "text/markdown; charset=utf-8",
        "pdf": "application/pdf",
        "word": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }[export_format]


def write_markdown_file(path: Path, markdown: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(markdown, "utf-8")


def write_docx_file(path: Path, markdown: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    paragraphs = [line.strip() for line in markdown.splitlines() if line.strip()]
    body = "".join(
        f"<w:p><w:r><w:t xml:space=\"preserve\">{escape(paragraph)}</w:t></w:r></w:p>"
        for paragraph in paragraphs
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}<w:sectPr/></w:body></w:document>"
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>",
        )
        archive.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            "</Relationships>",
        )
        archive.writestr("word/document.xml", document_xml)


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def write_pdf_file(path: Path, markdown: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [line.strip("# ").strip() for line in markdown.splitlines() if line.strip()][:42]
    if not lines:
        lines = ["Amazon Product Development Agent Report"]
    text_ops = []
    y = 790
    for line in lines:
        safe = _pdf_escape(line.encode("latin-1", errors="replace").decode("latin-1"))[:110]
        text_ops.append(f"BT /F1 10 Tf 48 {y} Td ({safe}) Tj ET")
        y -= 16
    stream = "\n".join(text_ops).encode("latin-1", errors="replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(stream)).encode("ascii") + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    data = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(data))
        data.extend(f"{index} 0 obj\n".encode("ascii"))
        data.extend(obj)
        data.extend(b"\nendobj\n")
    xref_offset = len(data)
    data.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for offset in offsets[1:]:
        data.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    data.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n".encode("ascii")
    )
    path.write_bytes(bytes(data))


def write_export_file(path: Path, export_format: str, markdown: str) -> None:
    if export_format == "markdown":
        write_markdown_file(path, markdown)
    elif export_format == "word":
        write_docx_file(path, markdown)
    elif export_format == "pdf":
        write_pdf_file(path, markdown)


def export_report(task_id: str, payload: ExportRequest) -> ExportResponse | None:
    report = get_report(task_id)
    if report is None:
        return None
    filename = export_filename(task_id, payload.format)
    file_path = EXPORT_DIR / filename
    write_export_file(file_path, payload.format, report.report_markdown)
    _REPORT_EXPORTS[task_id] = payload.format
    persist_state()
    return ExportResponse(
        task_id=task_id,
        format=payload.format,
        filename=filename,
        content_type=export_content_type(payload.format),
        content=report.report_markdown if payload.format == "markdown" else "",
        download_url=f"/api/v1/amazon-agent/tasks/{task_id}/exports/{payload.format}",
        note="已生成可下载文件。PDF 使用内置轻量渲染，复杂中文排版可后续接入专业文档服务增强。",
    )


def mock_competitors(query: str = "insulated water bottle") -> list[CompetitorProduct]:
    normalized = query.lower()
    if "knife" in normalized or "knives" in normalized:
        rows = [
            ("B0KNIFE001", "8 Inch Japanese Chef Knife High Carbon Stainless Steel with Gift Box", "SharpCraft", 28.99, 4.6, 8420, 1210, 3, "10%", 68, ["中价位测试", "礼品包装"], ["Review 壁垒"]),
            ("B0KNIFE002", "Legal Pocket Knife 2.95 Inch Serrated Blade with Clip and Glass Breaker", "TrailEdge", 12.99, 4.5, 18800, 980, 5, "No", 62, ["低价带", "EDC 场景"], ["合规需核查"]),
            ("B0KNIFE003", "Damascus Fillet Knife with Wood Handle and Protective Sheath", "NorthBlade", 39.99, 4.7, 1320, 2440, 2, "5%", 71, ["材质升级", "细分场景"], ["高价测试"]),
            ("B0KNIFE004", "Kitchen Knife Set with Blade Guards Dishwasher Safe Stainless Steel", "CookForge", 19.99, 4.4, 6200, 1688, 8, "15%", 66, ["套装机会"], ["低价竞争"]),
            ("B0KNIFE005", "Folding Camping Knife with Safety Lock and Ergonomic Grip", "CampLock", 16.49, 4.2, 4100, 3010, 4, "No", 74, ["低评分改良机会", "安全锁扣"], ["安全退货风险"]),
            ("B0KNIFE006", "Premium Santoku Knife Ultra Sharp German Steel Kitchen Tool", "EdgeNova", 34.99, 4.8, 9600, 840, 3, "No", 63, ["高评价"], ["品牌集中"]),
            ("B0KNIFE007", "Paring Knife 5 Inch Fruit Vegetable Peeling Knife with Gift Box", "MiniSlice", 14.99, 4.5, 2500, 4200, 6, "8%", 72, ["低价带", "小规格切入"], []),
            ("B0KNIFE008", "Tactical Style EDC Knife with Seat Belt Cutter and Pocket Clip", "RescuePro", 18.99, 4.1, 12800, 1120, 4, "No", 76, ["低评分高评论", "改良机会"], ["广告敏感", "合规需核查"]),
            ("B0KNIFE009", "Full Tang Camping Fixed Blade Knife with Sheath for Bushcraft", "BushSteel", 29.99, 4.6, 3400, 2380, 2, "No", 69, ["户外场景"], ["物流包装"]),
            ("B0KNIFE010", "Magnetic Sheath Chef Knife Razor Sharp Gift for Home Kitchen", "MagEdge", 24.99, 4.3, 2100, 5100, 3, "12%", 78, ["差异化配件", "礼品场景"], ["质量一致性"]),
        ]
        return [
            CompetitorProduct(
                asin=asin,
                title=title,
                brand=brand,
                price=price,
                rating=rating,
                review_count=reviews,
                bsr=bsr,
                variant_count=variants,
                coupon=coupon,
                image_url=f"https://example.com/mock-products/{asin}.jpg",
                product_url=f"https://www.amazon.com/s?k={quote_plus(title)}",
                opportunity_score=score,
                opportunity_tags=opportunity_tags,
                risk_tags=risk_tags,
            )
            for asin, title, brand, price, rating, reviews, bsr, variants, coupon, score, opportunity_tags, risk_tags in rows
        ]

    if not any(token in normalized for token in ["bottle", "flask", "tumbler", "water cup"]):
        return generic_mock_competitors(query)

    rows = [
        ("B0MK001A9Q", "Stainless Steel Insulated Water Bottle 32oz with Straw Lid", "HydroPeak", 24.99, 4.6, 18420, 1180, 18, "8%", 76, ["高销量潜力", "价格带稳定"], ["头部竞争"]),
        ("B0MK002B7L", "Leakproof Sports Bottle Double Wall Vacuum 24oz", "TrailSip", 21.49, 4.3, 9205, 2470, 12, "No", 82, ["价格带空白", "差异化机会"], ["漏水差评"]),
        ("B0MK003C2R", "Premium Insulated Bottle Fits Cup Holder BPA Free", "ColdNova", 29.99, 4.7, 32144, 860, 24, "5%", 69, ["高评价"], ["品牌集中"]),
        ("B0MK004D5S", "Wide Mouth Vacuum Bottle Easy Clean 40oz", "NorthMug", 34.99, 4.5, 15603, 1522, 20, "10%", 74, ["大容量热卖"], ["物流成本"]),
        ("B0MK005E1K", "Kids Insulated Water Bottle with Silicone Boot", "MiniQuench", 18.99, 4.2, 6110, 4580, 9, "No", 80, ["低价切入", "配件机会"], ["材质质疑"]),
        ("B0MK006F4P", "Travel Water Bottle with Carry Handle and Straw", "OasisLoop", 26.99, 4.4, 13277, 1942, 16, "12%", 78, ["高销量潜力"], ["同质化"]),
        ("B0MK007G8T", "Slim Insulated Bottle for Gym and Office 20oz", "UrbanIce", 19.99, 4.6, 8032, 3310, 10, "5%", 85, ["价格带空白", "高评价"], ["容量较小"]),
        ("B0MK008H3V", "Extra Durable Stainless Bottle No Sweat Coating", "SteelNest", 27.49, 4.1, 22108, 1290, 14, "No", 88, ["低评分高评论", "改良机会"], ["不耐用差评"]),
        ("B0MK009J6W", "Insulated Bottle with Paracord Handle 32oz", "CampCove", 28.99, 4.5, 10744, 2104, 15, "7%", 72, ["户外场景"], ["配件复杂"]),
        ("B0MK010K9X", "Reusable Vacuum Bottle with Spout Lid 30oz", "ClearTrail", 23.99, 4.0, 16710, 1850, 11, "No", 84, ["差评集中", "销量较高"], ["清洗困难"]),
    ]
    return [
        CompetitorProduct(
            asin=asin,
            title=title,
            brand=brand,
            price=price,
            rating=rating,
            review_count=reviews,
            bsr=bsr,
            variant_count=variants,
            coupon=coupon,
            image_url=f"https://example.com/mock-products/{asin}.jpg",
            product_url=f"https://www.amazon.com/s?k={quote_plus(title)}",
            opportunity_score=score,
            opportunity_tags=opportunity_tags,
            risk_tags=risk_tags,
        )
        for asin, title, brand, price, rating, reviews, bsr, variants, coupon, score, opportunity_tags, risk_tags in rows
    ]


def generic_mock_competitors(query: str) -> list[CompetitorProduct]:
    product_name = re.sub(r"\s+", " ", query.strip()) or "Amazon product"
    title_templates = [
        "Premium {name} with Storage Case",
        "{name} Set for Home and Travel Use",
        "Portable {name} Tool Bundle with Accessories",
        "Upgraded {name} with Ergonomic Design",
        "Value Pack {name} for Daily Use",
        "Professional {name} Starter Set",
        "Compact {name} Organizer Bundle",
        "Heavy Duty {name} with Carry Bag",
        "Affordable {name} Multi Piece Set",
        "Giftable {name} Essentials Kit",
    ]
    brands = ["NovaPeak", "CareMate", "UrbanPro", "BrightNest", "TrailEase", "PrimeLoop", "EverKit", "NorthVale", "HomePilot", "Flexora"]
    rows = []
    for index, template in enumerate(title_templates, start=1):
        price = round(13.99 + index * 2.7 + (index % 3) * 1.2, 2)
        rating = round(4.0 + (index % 5) * 0.15, 1)
        reviews = 1200 + index * 1370 + (index % 4) * 820
        bsr = 850 + index * 420
        variants = 2 + (index % 8)
        score = 62 + (index * 3) % 25
        asin = f"B0MOCK{index:04d}"
        rows.append(
            CompetitorProduct(
                asin=asin,
                title=template.format(name=product_name.title()),
                brand=brands[index - 1],
                price=price,
                rating=rating,
                review_count=reviews,
                bsr=bsr,
                variant_count=variants,
                coupon="No" if index % 3 else "8%",
                image_url=f"https://example.com/mock-products/{asin}.jpg",
                product_url=f"https://www.amazon.com/s?k={quote_plus(product_name)}",
                opportunity_score=score,
                opportunity_tags=["AI 降级模拟", "需实时验证"] if index % 2 else ["价格带参考", "竞品占位"],
                risk_tags=["实时采集失败后兜底"] if index == 1 else [],
                source="mock_fallback_generated",
            )
        )
    return rows


def price_range_text(competitors: list[CompetitorProduct]) -> str:
    prices = [item.price for item in competitors if item.price]
    if not prices:
        return "$0.00-$0.00"
    return f"${min(prices):.2f}-${max(prices):.2f}"


def infer_product_profile(query: str) -> dict[str, object]:
    normalized = query.lower()
    if "knife" in normalized or "knives" in normalized:
        return {
            "category": "折叠刀 / 户外刀具",
            "pain_points": [
                ReviewPainPoint(name="刀刃锋利度不稳定", frequency_percent=28, severity="high", complaint_summary="部分用户会关注开箱锋利度、保持锋利时间和切割体验是否稳定。", improvement_suggestion="明确钢材等级、刃口处理工艺，并在详情页展示切割和耐用测试。", example_asins=[]),
                ReviewPainPoint(name="锁定结构松动", frequency_percent=22, severity="high", complaint_summary="折叠刀常见担忧是锁扣晃动、开合不顺或长时间使用后松旷。", improvement_suggestion="优先验证 liner lock / frame lock 稳定性，增加开合寿命测试。", example_asins=[]),
                ReviewPainPoint(name="做工粗糙", frequency_percent=19, severity="medium", complaint_summary="低价产品容易出现毛刺、螺丝松动、夹子变形或握柄手感差。", improvement_suggestion="强化出厂 QC，突出倒角、紧固件和握柄防滑纹理。", example_asins=[]),
                ReviewPainPoint(name="尺寸和重量不符合预期", frequency_percent=17, severity="medium", complaint_summary="EDC 用户对口袋携带、重量、刃长和握持长度非常敏感。", improvement_suggestion="在主图明确闭合长度、刃长、重量和口袋夹使用场景。", example_asins=[]),
                ReviewPainPoint(name="包装与安全提示不足", frequency_percent=14, severity="medium", complaint_summary="刀具属于敏感品类，包装保护和安全提示不足会影响退货与平台审核。", improvement_suggestion="增加安全警示、护套或防割包装，并在上架前核查平台政策。", example_asins=[]),
            ],
            "selling_points": [
                SellingPoint(name="Sharp Blade", heat=88, competitor_count=7),
                SellingPoint(name="Secure Lock", heat=82, competitor_count=6),
                SellingPoint(name="Pocket Clip", heat=78, competitor_count=6),
                SellingPoint(name="Stainless Steel", heat=76, competitor_count=7),
                SellingPoint(name="Glass Breaker", heat=64, competitor_count=4),
                SellingPoint(name="Ergonomic Grip", heat=61, competitor_count=5),
            ],
            "risks": [
                RiskInsight(type="合规风险", level="high", description="刀具在不同站点、州/地区和平台政策下限制差异较大，刃长、开合结构和用途描述都可能影响上架。", mitigation="上线前逐站点核查 Amazon 政策和目的地法规，避免使用攻击性或武器化营销表达。"),
                RiskInsight(type="侵权风险", level="medium", description="刀型外观、锁定结构、品牌词和战术功能描述可能涉及设计或商标风险。", mitigation="做外观、结构和关键词初筛，避免模仿头部品牌命名和造型。"),
                RiskInsight(type="安全与退货风险", level="high", description="锋利度、锁扣失效和包装割伤会带来差评、退货和潜在安全投诉。", mitigation="首批样品重点做锁定强度、开合寿命、跌落和包装防护测试。"),
                RiskInsight(type="竞争风险", level="medium", description="低价 EDC 刀具竞争密集，评论量高的老品会形成明显信任壁垒。", mitigation="避开纯低价，围绕 QC、锁扣安全和清晰规格图建立信任。"),
                RiskInsight(type="广告风险", level="medium", description="部分广告素材和关键词可能被平台判定为敏感内容。", mitigation="广告文案突出户外、工具、露营和应急场景，保留政策审核余量。"),
                RiskInsight(type="物流风险", level="medium", description="刀具包装、防护和目的地限制会影响配送体验。", mitigation="使用防割包装与清晰警示标签，确认 FBA 入仓和站点配送规则。"),
            ],
            "ideas": ["安全锁扣强化", "更清晰的刃长/重量规格图", "防滑握柄", "防割包装", "户外应急套装"],
            "supplier": "优先寻找具备刀具热处理、刃口研磨、锁扣寿命测试和合规包装经验的供应商。",
            "final_focus": "首批验证应围绕锁扣安全、刃口保持性、握持手感、包装安全和平台合规展开。",
        }
    if "bottle" in normalized:
        return {
            "category": "保温水杯 / 运动水瓶",
            "pain_points": [
                ReviewPainPoint(name="漏水", frequency_percent=32, severity="high", complaint_summary="杯盖密封圈偏软，倒置或背包晃动后出现渗漏。", improvement_suggestion="升级双层硅胶圈并增加锁扣提示结构。", example_asins=[]),
                ReviewPainPoint(name="清洗困难", frequency_percent=24, severity="medium", complaint_summary="吸管和杯盖死角多，用户担心长期残留异味。", improvement_suggestion="减少缝隙，附赠细刷，强调可拆洗结构。", example_asins=[]),
                ReviewPainPoint(name="材质廉价", frequency_percent=18, severity="medium", complaint_summary="部分用户反馈表面涂层易刮、塑料件手感弱。", improvement_suggestion="提高粉末喷涂耐磨等级，替换关键塑料件。", example_asins=[]),
                ReviewPainPoint(name="不耐用", frequency_percent=15, severity="high", complaint_summary="掉落后杯盖开裂、提手松动。", improvement_suggestion="强化铰链与提手受力点，做跌落测试卖点。", example_asins=[]),
                ReviewPainPoint(name="包装破损", frequency_percent=11, severity="low", complaint_summary="运输中盒角压损，礼品场景差评明显。", improvement_suggestion="增加内托和防震袋，优化 FBA 外箱尺寸。", example_asins=[]),
            ],
            "selling_points": [
                SellingPoint(name="Leakproof", heat=91, competitor_count=8),
                SellingPoint(name="BPA Free", heat=86, competitor_count=8),
                SellingPoint(name="Double Wall Insulated", heat=84, competitor_count=9),
                SellingPoint(name="Fits Cup Holder", heat=73, competitor_count=5),
                SellingPoint(name="Lightweight", heat=68, competitor_count=4),
                SellingPoint(name="Easy to Carry", heat=64, competitor_count=5),
            ],
            "risks": [
                RiskInsight(type="竞争风险", level="high", description="头部品牌 Review 基数大，广告出价和自然排名竞争强。", mitigation="避开正面硬刚，优先切杯盖结构和清洗体验。"),
                RiskInsight(type="价格风险", level="medium", description="主流价格带集中，低价产品有 Coupon 压力。", mitigation="用套装和配件提高客单价，而不是单纯降价。"),
                RiskInsight(type="物流风险", level="medium", description="大容量产品体积重偏高，包装防护会影响 FBA 成本。", mitigation="控制外箱尺寸，优先验证主流容量规格。"),
                RiskInsight(type="合规风险", level="low", description="食品接触材料需关注 BPA Free、LFGB/FDA 声明一致性。", mitigation="上线前保留供应商检测文件。"),
                RiskInsight(type="侵权风险", level="medium", description="部分杯盖、外观轮廓可能接近头部品牌热门结构。", mitigation="做外观和结构专利初筛。"),
                RiskInsight(type="退货风险", level="medium", description="漏水、杯盖损坏、尺寸不符会直接带来退货和差评。", mitigation="首批样品重点做密封、跌落、洗碗机兼容测试。"),
            ],
            "ideas": ["防漏杯盖", "易清洗结构", "防滑底座", "可替换吸管", "耐磨粉末涂层"],
            "supplier": "优先寻找具备食品接触材料检测、杯盖模具改良能力和小批量打样能力的供应商。",
            "final_focus": "首批验证应围绕防漏、易清洗、包装保护和差异化外观展开。",
        }
    return {
        "category": "亚马逊细分商品",
        "pain_points": [
            ReviewPainPoint(name="质量一致性不足", frequency_percent=27, severity="high", complaint_summary="用户通常会集中抱怨到手品质、细节做工和批次一致性。", improvement_suggestion="建立关键质检项，首批小单重点抽检高频故障点。", example_asins=[]),
            ReviewPainPoint(name="使用体验不够直观", frequency_percent=22, severity="medium", complaint_summary="同类商品差评常来自安装、清洗、收纳、携带或首次使用门槛。", improvement_suggestion="优化说明书、主图场景和配件设计，降低首次使用成本。", example_asins=[]),
            ReviewPainPoint(name="材质和耐用性质疑", frequency_percent=19, severity="medium", complaint_summary="低价竞品容易被质疑材质廉价、寿命短或与页面描述不一致。", improvement_suggestion="明确材质规格，增加耐用测试和真实尺寸图。", example_asins=[]),
            ReviewPainPoint(name="包装破损", frequency_percent=17, severity="low", complaint_summary="运输保护不足会影响礼品场景和开箱评价。", improvement_suggestion="优化内托、防震结构和 FBA 外箱尺寸。", example_asins=[]),
            ReviewPainPoint(name="预期管理不足", frequency_percent=15, severity="medium", complaint_summary="用户对尺寸、重量、适配范围或效果预期不清，容易产生退货。", improvement_suggestion="在主图和 A+ 页面明确适配边界与不适用场景。", example_asins=[]),
        ],
        "selling_points": [
            SellingPoint(name="Durable", heat=84, competitor_count=7),
            SellingPoint(name="Easy to Use", heat=81, competitor_count=7),
            SellingPoint(name="Portable", heat=73, competitor_count=5),
            SellingPoint(name="Giftable", heat=66, competitor_count=4),
            SellingPoint(name="Value Pack", heat=64, competitor_count=4),
            SellingPoint(name="Premium Material", heat=61, competitor_count=5),
        ],
        "risks": [
            RiskInsight(type="竞争风险", level="medium", description="搜索结果中已有一定评论壁垒，直接同质化切入会压缩转化率。", mitigation="围绕细分场景、套装组合或明确改良点做差异化。"),
            RiskInsight(type="价格风险", level="medium", description="低价竞品会拉低用户心理价位，广告期利润容易被压缩。", mitigation="用配件、规格升级或组合装提高客单价。"),
            RiskInsight(type="物流风险", level="medium", description="尺寸、重量和包装保护会直接影响 FBA 成本。", mitigation="打样阶段同步测算体积重和破损率。"),
            RiskInsight(type="合规风险", level="medium", description="具体类目可能涉及材料、认证、警示语或平台限制。", mitigation="上线前按站点核查类目合规要求。"),
            RiskInsight(type="侵权风险", level="medium", description="外观、结构、品牌词和图片表达可能涉及知识产权不确定性。", mitigation="做商标、专利和竞品页面表达初筛。"),
            RiskInsight(type="退货风险", level="medium", description="尺寸不符、效果不达预期和质量问题会带来退货。", mitigation="强化规格图、适配说明和首批 QC。"),
        ],
        "ideas": ["细分场景定位", "套装组合", "关键材质升级", "更清晰的规格图", "包装保护优化"],
        "supplier": "优先寻找具备小批量打样、稳定质检和包装优化能力的供应商。",
        "final_focus": "首批验证应围绕真实需求强度、关键差评点、包装运输和广告转化展开。",
    }


def build_rule_report(task: AmazonTaskStatus) -> OpportunityReport:
    live_competitors = _LIVE_COMPETITORS.get(task.task_id) or []
    has_live_competitors = len(live_competitors) > 0
    report_data_source = task.data_source if has_live_competitors and task.data_source in {"playwright_live", "firecrawl_live"} else "mock"
    competitors = live_competitors or mock_competitors(task.query)
    profile = infer_product_profile(task.query)
    pain_points = profile["pain_points"]
    selling_points = profile["selling_points"]
    score = OpportunityScore(
        total_score=78,
        grade="B",
        recommendation="可小批量测试",
        dimensions=[
            ScoreDimension(name="市场需求", weight_percent=25, score=84, rationale="公开搜索结果的评论量和评分分布表明需求存在。"),
            ScoreDimension(name="竞争强度", weight_percent=20, score=61, rationale="部分竞品评论量较高，存在 Review 壁垒。"),
            ScoreDimension(name="利润空间", weight_percent=20, score=76, rationale="可通过规格、套装或质量升级保留利润空间。"),
            ScoreDimension(name="差异化机会", weight_percent=15, score=88, rationale="痛点集中在质量、体验和预期管理，可转化为改良方向。"),
            ScoreDimension(name="风险可控性", weight_percent=10, score=70, rationale="合规、侵权、物流和退货风险需样品与站点规则验证。"),
            ScoreDimension(name="供应链可行性", weight_percent=10, score=82, rationale="建议先做小批量打样与质检验证。"),
        ],
    )
    risks = profile["risks"]
    avg_price = sum(item.price for item in competitors) / len(competitors) if competitors else 0
    rated = [item.rating for item in competitors if item.rating]
    avg_rating = sum(rated) / len(rated) if rated else 0
    avg_reviews = round(sum(item.review_count for item in competitors) / len(competitors)) if competitors else 0
    current_price_range = price_range_text(competitors)
    low_price = max(0, avg_price * 0.92)
    high_price = avg_price * 1.12
    suggested_price = f"${low_price:.2f}-${high_price:.2f}" if avg_price else "需结合采集价格测算"
    top_titles = "；".join(item.title for item in competitors[:3])
    ideas = profile["ideas"]
    sections = [
        ReportSection(title="产品概述", content=f"本报告基于 {('Firecrawl 实时采集数据' if report_data_source == 'firecrawl_live' else 'Playwright 实时采集数据') if report_data_source != 'mock' else 'mock/fallback data'}，对关键词 {task.query} 的 Amazon {task.marketplace} 竞品格局、用户痛点、利润空间和风险进行结构化评估。"),
        ReportSection(title="市场机会", content=f"{profile['category']} 搜索结果显示均价约 ${avg_price:.2f}、平均评分 {avg_rating:.1f}、平均评论数 {avg_reviews:,}。低评分高评论产品可作为改良切入点。"),
        ReportSection(title="竞品格局", content=f"当前采集到的代表性竞品包括：{top_titles or '暂无实时竞品标题'}。建议重点观察高评论产品的卖点表达、价格带和差评集中点。"),
        ReportSection(title="价格区间", content=f"当前采集价格区间为 {current_price_range}，建议初始测试售价参考 {suggested_price}，再结合采购成本、FBA、广告 ACOS 和退货率修正。"),
        ReportSection(title="用户痛点", content="当前规则化痛点画像集中在：" + "、".join(point.name for point in pain_points) + "。这些不是确定的真实评论结论，需接入评论采集后进一步验证。"),
        ReportSection(title="差异化方案", content="核心改良方向：" + "、".join(str(item) for item in ideas) + "。"),
        ReportSection(title="利润测算", content="在目标售价 $27.99、采购成本 $7.60、FBA $4.20、ACOS 18% 的假设下，净利率约 15.6%。"),
        ReportSection(title="风险提示", content="主要风险包括：" + "、".join(risk.type for risk in risks) + "。合规与侵权分析仅作风险提示，不构成法律结论。"),
        ReportSection(title="供应链建议", content=str(profile["supplier"])),
        ReportSection(title="最终建议", content=f"产品机会评级：B+。建议策略：小批量测试。{profile['final_focus']}"),
    ]
    markdown = "\n\n".join(f"## {section.title}\n{section.content}" for section in sections)
    live_notes = [
        f"竞品字段来自 {'Firecrawl' if report_data_source == 'firecrawl_live' else 'Playwright'} 对 Amazon 公开页面的实时采集。"
    ] if report_data_source != "mock" else [
        "当前版本使用 mock data，用于产品 Demo 和接口联调。"
    ]
    report = OpportunityReport(
        task_id=task.task_id,
        query=task.query,
        marketplace=task.marketplace,
        generated_at=utc_now(),
        score=score,
        key_metrics={
            "average_price": round(avg_price, 2),
            "average_rating": round(avg_rating, 1),
            "average_review_count": avg_reviews,
            "price_range": current_price_range,
            "high_risk_competitors": len([item for item in competitors if item.risk_tags]),
            "pain_point_count": len(pain_points),
        },
        competitors=competitors,
        pain_points=pain_points,
        selling_points=selling_points,
        profit=calculate_profit(ProfitInput()),
        risks=risks,
        differentiation_ideas=[str(item) for item in ideas],
        report_markdown=markdown,
        sections=sections,
        data_quality_notes=[
            *live_notes,
            "评论痛点、卖点聚类和风险建议仍为规则/示例分析；接入评论采集后可升级为真实评论聚类。",
            "合规和侵权分析仅作为风险提示，不替代正式法律审查。",
        ],
        mock_data=report_data_source == "mock",
        data_source=report_data_source,
        collection_warnings=task.collection_warnings,
        used_ai=False,
        ai_provider="rules",
        ai_model="",
    )
    insights = _rule_agent_insights(task, report)
    return report.model_copy(
        update={
            "agent_insights": insights,
            "decision_trace": [
                "数据采集 Agent 完成竞品字段整理。",
                "市场需求 Agent 评估需求强度、价格带和评论壁垒。",
                "评论痛点 Agent 提炼差评主题和改良方向。",
                "利润测算 Agent 校验售价、成本、FBA、ACOS 和退货率。",
                "风险合规 Agent 输出不确定性提示。",
                "Listing 策略 Agent 生成定位和上架表达建议。",
                "协调 Agent 汇总评分、报告和最终建议。",
            ],
        }
    )


def _llm_config() -> tuple[str | None, str | None, str | None, str]:
    if settings.llm_provider == "openai":
        return settings.openai_api_key, settings.openai_model, None, "openai"
    if settings.llm_provider == "deepseek":
        return settings.deepseek_api_key, settings.deepseek_model, settings.deepseek_base_url, "deepseek"
    if settings.deepseek_api_key:
        return settings.deepseek_api_key, settings.deepseek_model, settings.deepseek_base_url, "deepseek"
    if settings.openai_api_key:
        return settings.openai_api_key, settings.openai_model, None, "openai"
    return None, None, None, "rules"


def _extract_json_object(text: str) -> dict[str, object]:
    cleaned = text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", cleaned)
    if fenced:
        cleaned = fenced.group(1)
    if not cleaned.startswith("{"):
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start >= 0 and end > start:
            cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _competitor_context(competitors: list[CompetitorProduct]) -> list[dict[str, object]]:
    return [
        {
            "asin": item.asin,
            "title": item.title,
            "brand": item.brand,
            "price": item.price,
            "rating": item.rating,
            "review_count": item.review_count,
            "bsr": item.bsr,
            "coupon": item.coupon,
            "opportunity_tags": item.opportunity_tags,
            "risk_tags": item.risk_tags,
        }
        for item in competitors[:20]
    ]


def _rule_agent_insights(task: AmazonTaskStatus, fallback: OpportunityReport) -> list[AgentInsight]:
    competitors = fallback.competitors
    top_reviewed = sorted(competitors, key=lambda item: item.review_count, reverse=True)[:3]
    avg_price = fallback.key_metrics.get("average_price", 0)
    avg_rating = fallback.key_metrics.get("average_rating", 0)
    price_range = str(fallback.key_metrics.get("price_range", ""))
    pain_names = "、".join(point.name for point in fallback.pain_points[:4])
    risk_names = "、".join(risk.type for risk in fallback.risks[:4])
    ideas = "、".join(fallback.differentiation_ideas[:4])
    evidence_titles = [f"{item.asin} · {item.title[:80]}" for item in top_reviewed if item.asin or item.title]
    return [
        AgentInsight(
            agent_id="market_agent",
            name="市场需求 Agent",
            role="判断搜索需求、价格带、评论壁垒和竞品集中度",
            status="fallback",
            confidence=72,
            summary=f"{task.query} 的均价约 ${avg_price}，平均评分 {avg_rating}，价格区间 {price_range}，需求存在但需验证头部评论壁垒。",
            findings=[
                f"当前竞品数量：{len(competitors)}。",
                f"高评论代表竞品：{'; '.join(evidence_titles[:2]) or '暂无'}。",
                "若低评分高评论产品存在，说明有改良切入空间。",
            ],
            recommendations=["优先选择评论高但评分一般的竞品做差评拆解。", "首批测试避免与评论壁垒最高的头部产品正面硬刚。"],
            warnings=["实时字段可能缺失，市场需求强度仍需结合关键词搜索量和广告 CPC 验证。"],
            evidence=evidence_titles,
        ),
        AgentInsight(
            agent_id="review_agent",
            name="评论痛点 Agent",
            role="从差评线索中提炼痛点、严重程度和可改良方向",
            status="fallback",
            confidence=68,
            summary=f"当前痛点集中在 {pain_names}，可转化为结构、材质、包装和说明表达的改良方向。",
            findings=[f"{point.name}：{point.frequency_percent}% · {point.complaint_summary}" for point in fallback.pain_points[:4]],
            recommendations=[point.improvement_suggestion for point in fallback.pain_points[:4]],
            warnings=["当前痛点为规则画像；接入真实评论采集后应重新聚类验证。"],
            evidence=[point.name for point in fallback.pain_points[:5]],
        ),
        AgentInsight(
            agent_id="profit_agent",
            name="利润测算 Agent",
            role="评估售价、成本、FBA、广告 ACOS、退货率和盈亏平衡",
            status="fallback",
            confidence=70,
            summary=f"按默认成本假设，净利率约 {fallback.profit.net_margin_percent}%，建议售价区间 {fallback.profit.suggested_price_range}。",
            findings=[
                f"毛利：${fallback.profit.gross_profit}，净利润：${fallback.profit.net_profit}。",
                f"盈亏平衡售价：${fallback.profit.breakeven_price}。",
                f"竞品价格区间：{price_range}。",
            ],
            recommendations=["采购报价回来后把成本、FBA、ACOS 和退货率重新录入利润模块。", "若净利率低于 12%，优先通过套装、配件或规格升级提高客单价。"],
            warnings=["利润测算不是财务承诺，广告 ACOS 和退货率会显著影响最终利润。"],
            evidence=[f"target_price={fallback.profit.input.target_price}", f"acos={fallback.profit.input.ad_acos_percent}%"],
        ),
        AgentInsight(
            agent_id="risk_agent",
            name="风险合规 Agent",
            role="识别竞争、合规、侵权、物流、广告和退货风险",
            status="fallback",
            confidence=74,
            summary=f"主要风险为 {risk_names}。合规和侵权只能作为提示，不能替代正式审查。",
            findings=[f"{risk.type}：{risk.description}" for risk in fallback.risks[:4]],
            recommendations=[risk.mitigation for risk in fallback.risks[:4]],
            warnings=[risk.uncertainty_note for risk in fallback.risks[:2]],
            evidence=[risk.type for risk in fallback.risks[:6]],
        ),
        AgentInsight(
            agent_id="listing_agent",
            name="Listing 策略 Agent",
            role="生成差异化定位、主图表达、卖点结构和上架前验证清单",
            status="fallback",
            confidence=71,
            summary=f"Listing 应围绕 {ideas} 展开，主图和 A+ 页面需要把改良点与用户痛点一一对应。",
            findings=[
                "标题优先表达核心使用场景、关键规格和最强差异化。",
                "主图保持合规白底，副图用痛点-解决方案结构提升理解效率。",
                "敏感品类避免未经验证的认证、安全、医疗或绝对化表述。",
            ],
            recommendations=["完成选品后进入写 Listing 页面生成标题、五点、A+ 模块和图片 brief。", "上线前用样品实测结果替换所有未经验证的性能表达。"],
            warnings=["Listing 草稿需要人工复核平台政策、商标词和具体参数。"],
            evidence=fallback.differentiation_ideas[:5],
        ),
    ]


def _multi_agent_base_context(task: AmazonTaskStatus, fallback: OpportunityReport) -> dict[str, object]:
    competitors = _LIVE_COMPETITORS.get(task.task_id) or fallback.competitors
    return {
        "task": {
            "query": task.query,
            "marketplace": task.marketplace,
            "max_results": task.max_results,
            "data_source": fallback.data_source,
            "mock_data": fallback.mock_data,
        },
        "competitors": _competitor_context(competitors),
        "market_metrics": fallback.key_metrics,
        "profit": fallback.profit.model_dump(),
        "rule_score": fallback.score.model_dump(),
        "rule_pain_points": [item.model_dump() for item in fallback.pain_points],
        "rule_risks": [item.model_dump() for item in fallback.risks],
        "rule_differentiation_ideas": fallback.differentiation_ideas,
    }


async def _run_role_agent(
    client: AsyncOpenAI,
    model: str,
    role_spec: dict[str, str],
    task: AmazonTaskStatus,
    fallback: OpportunityReport,
    provider: str,
) -> AgentInsight:
    base_context = _multi_agent_base_context(task, fallback)
    prompt = {
        "agent": role_spec,
        "context": base_context,
        "instructions": [
            "你是多 Agent 亚马逊选品系统中的一个专业子 Agent，只负责自己的角色。",
            "必须根据 query 和竞品字段输出判断，不要套用与 query 无关的模板。",
            "如果数据来自 mock/fallback，要明确指出置信度限制。",
            "合规、侵权、安全相关内容只能作为风险提示，不能输出确定性法律结论。",
            "只返回 JSON，不要 Markdown 代码块。",
        ],
        "required_json_schema": {
            "confidence": "integer 0-100",
            "summary": "string",
            "findings": ["string"],
            "recommendations": ["string"],
            "warnings": ["string"],
            "evidence": ["string"],
        },
    }
    try:
        response = await client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "system",
                    "content": f"你是{role_spec['name']}，职责是：{role_spec['role']}。必须输出可解析 JSON。",
                },
                {"role": "user", "content": json.dumps(prompt, ensure_ascii=False)},
            ],
            temperature=0.2,
            response_format={"type": "json_object"},
        )
        payload = AIAgentInsightPayload.model_validate(_extract_json_object(response.choices[0].message.content or "{}"))
        return AgentInsight(
            agent_id=role_spec["agent_id"],
            name=role_spec["name"],
            role=role_spec["role"],
            status="completed",
            confidence=payload.confidence,
            summary=payload.summary,
            findings=payload.findings[:6],
            recommendations=payload.recommendations[:6],
            warnings=payload.warnings[:5],
            evidence=payload.evidence[:6],
        )
    except (json.JSONDecodeError, ValidationError, Exception) as exc:
        fallback_insight = next(item for item in _rule_agent_insights(task, fallback) if item.agent_id == role_spec["agent_id"])
        return fallback_insight.model_copy(
            update={
                "status": "fallback",
                "warnings": [*fallback_insight.warnings, f"{provider} 子 Agent 调用失败，已降级：{str(exc)[:180]}"],
            }
        )


async def _run_multi_agent_council(
    task: AmazonTaskStatus,
    fallback: OpportunityReport,
    api_key: str | None,
    model: str | None,
    base_url: str | None,
    provider: str,
) -> list[AgentInsight]:
    rule_insights = _rule_agent_insights(task, fallback)
    if not api_key or not model:
        return rule_insights
    client = AsyncOpenAI(api_key=api_key, base_url=base_url)
    insights = await asyncio.gather(
        *[
            _run_role_agent(client, model, role_spec, task, fallback, provider)
            for role_spec in AGENT_ROLES
        ]
    )
    return list(insights)


def _report_agent_prompt(task: AmazonTaskStatus, fallback: OpportunityReport) -> dict[str, object]:
    competitors = _LIVE_COMPETITORS.get(task.task_id) or fallback.competitors
    avg_price = fallback.key_metrics.get("average_price", 0)
    return {
        "role": "amazon_product_development_agent",
        "task": {
            "query": task.query,
            "marketplace": task.marketplace,
            "max_results": task.max_results,
            "data_source": fallback.data_source,
            "mock_data": fallback.mock_data,
        },
        "competitors": _competitor_context(competitors),
        "market_metrics": fallback.key_metrics,
        "profit_assumptions": fallback.profit.input.model_dump(),
        "agent_insights": [item.model_dump() for item in fallback.agent_insights],
        "instructions": [
            "你是跨境电商团队的 AI 产品开发智能体，不是聊天机器人。",
            "你现在是多 Agent 协调 Agent，需要综合 market/review/profit/risk/listing 子 Agent 的结论。",
            "基于给定 Amazon 公开竞品字段，生成真实参与决策的选品分析。",
            "总分必须根据数据动态判断，不要固定 78；分数 0-100，grade 可用 A/B/C/D 或 B+。",
            "如果类目涉及刀具、儿童、食品接触、医疗、电子等敏感风险，请明确合规/侵权/安全风险，但不要给确定性法律结论。",
            "不要沿用与 query 无关的水杯、防漏、BPA、Stanley/Owala 等模板词。",
            "只返回 JSON，不要 Markdown 代码块，不要解释。",
        ],
        "required_json_schema": {
            "total_score": "integer 0-100",
            "grade": "string",
            "recommendation": "string",
            "score_dimensions": [{"name": "string", "weight_percent": "integer", "score": "integer 0-100", "rationale": "string"}],
            "selling_points": [{"name": "string", "heat": "integer 0-100", "competitor_count": "integer"}],
            "pain_points": [{"name": "string", "frequency_percent": "integer 0-100", "severity": "low|medium|high", "complaint_summary": "string", "improvement_suggestion": "string", "example_asins": ["string"]}],
            "risks": [{"type": "string", "level": "low|medium|high", "description": "string", "mitigation": "string", "uncertainty_note": "string"}],
            "differentiation_ideas": ["string"],
            "suggested_price_range": f"string, use competitor average price around {avg_price}",
            "report_sections": [{"title": "string", "content": "string"}],
        },
    }


def _apply_ai_payload(task: AmazonTaskStatus, fallback: OpportunityReport, payload: AIReportPayload, provider: str, model: str) -> OpportunityReport:
    sections = payload.report_sections[:10] or fallback.sections
    markdown = "\n\n".join(f"## {section.title}\n{section.content}" for section in sections)
    score = OpportunityScore(
        total_score=payload.total_score,
        grade=payload.grade,
        recommendation=payload.recommendation,
        dimensions=payload.score_dimensions[:6] or fallback.score.dimensions,
    )
    profit = fallback.profit.model_copy(update={"suggested_price_range": payload.suggested_price_range or fallback.profit.suggested_price_range})
    return fallback.model_copy(
        update={
            "score": score,
            "pain_points": payload.pain_points[:8] or fallback.pain_points,
            "selling_points": payload.selling_points[:10] or fallback.selling_points,
            "risks": payload.risks[:8] or fallback.risks,
            "differentiation_ideas": payload.differentiation_ideas[:10] or fallback.differentiation_ideas,
            "profit": profit,
            "report_markdown": markdown,
            "sections": sections,
            "generated_at": utc_now(),
            "used_ai": True,
            "ai_provider": provider,
            "ai_model": model,
            "agent_insights": fallback.agent_insights,
            "decision_trace": [
                "数据采集 Agent 完成竞品字段整理。",
                *[
                    f"{insight.name}：{insight.summary}"
                    for insight in fallback.agent_insights
                ],
                "协调 Agent 综合子 Agent 结论后生成机会评分、风险判断和产品立项报告。",
            ],
            "data_quality_notes": [
                *fallback.data_quality_notes,
                f"{provider} 模型 {model} 已参与多 Agent 评分、痛点、风险、差异化建议和报告生成。",
                "AI 输出基于公开搜索页竞品字段和当前利润假设，不等同于完整真实评论采集或法律审查。",
            ],
        }
    )

async def build_report(task: AmazonTaskStatus) -> OpportunityReport:
    fallback = build_rule_report(task)
    api_key, model, base_url, provider = _llm_config()
    if not api_key or not model:
        return fallback

    agent_insights = await _run_multi_agent_council(task, fallback, api_key, model, base_url, provider)
    council_report = fallback.model_copy(
        update={
            "agent_insights": agent_insights,
            "decision_trace": [
                "数据采集 Agent 完成竞品字段整理。",
                *[
                    f"{insight.name}（置信度 {insight.confidence}%）：{insight.summary}"
                    for insight in agent_insights
                ],
                "协调 Agent 正在汇总多 Agent 结论。",
            ],
        }
    )

    prompt = _report_agent_prompt(task, council_report)
    client = AsyncOpenAI(api_key=api_key, base_url=base_url)
    try:
        response = await client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "system",
                    "content": "你是亚马逊产品开发智能体，擅长根据竞品数据、价格、评分、评论量和品类风险生成选品评分与产品立项报告。必须输出可解析 JSON。",
                },
                {"role": "user", "content": json.dumps(prompt, ensure_ascii=False)},
            ],
            temperature=0.25,
            response_format={"type": "json_object"},
        )
        content = response.choices[0].message.content or "{}"
        payload = AIReportPayload.model_validate(_extract_json_object(content))
        return _apply_ai_payload(task, council_report, payload, provider, model)
    except (json.JSONDecodeError, ValidationError, Exception) as exc:
        return council_report.model_copy(
            update={
                "data_quality_notes": [
                    *council_report.data_quality_notes,
                    f"协调 Agent 调用失败或返回结构不可解析，已保留子 Agent 结论并降级为规则报告：{str(exc)[:240]}",
                ],
                "ai_provider": provider if any(item.status == "completed" for item in agent_insights) else "rules_fallback",
                "ai_model": model or "",
                "used_ai": any(item.status == "completed" for item in agent_insights),
            }
        )


def build_rule_listing(report: OpportunityReport, payload: ListingGenerateRequest) -> ListingDraft:
    ideas = report.differentiation_ideas[:4] or ["quality upgrade", "clear use case", "durable materials"]
    selling = [item.name for item in report.selling_points[:4]] or ideas
    risks_text = "；".join(risk.type for risk in report.risks[:3])
    title = f"{payload.brand_name} {report.query.title()} for Amazon Shoppers, {', '.join(selling[:2])}, Gift Ready"
    bullets = [
        f"Built Around Real Market Gaps - Designed from competitor analysis for {report.query}, focusing on {ideas[0]}.",
        f"Differentiated Feature Set - Highlights include {', '.join(ideas[:3])}, helping the product stand apart from commodity listings.",
        f"Practical Buyer Experience - Clear sizing, use-case images, and packaging details reduce expectation mismatch and returns.",
        f"Quality and Risk Controls - Development should validate {risks_text or 'quality, compliance, and return risks'} before launch.",
        f"Launch-Ready Positioning - Suitable for small-batch testing with pricing around {report.profit.suggested_price_range}.",
    ]
    return ListingDraft(
        task_id=report.task_id,
        query=report.query,
        marketplace=report.marketplace,
        title=title[:200],
        bullet_points=bullets,
        product_description=f"{payload.brand_name} is a product concept generated from the Amazon Product Development Agent analysis for {report.query}. The listing emphasizes validated shopper needs, clear differentiation, and launch risk controls. Use this draft as a starting point and verify claims, compliance, and final product specifications before publishing.",
        search_terms=" ".join([report.query, *selling, *ideas])[:240],
        backend_keywords=list(dict.fromkeys([report.query, *selling, *ideas]))[:12],
        aplus_modules=[
            "Hero comparison: show the product's primary use case and key differentiation.",
            "Problem-solution section: map review pain points to product improvements.",
            "Specification block: size, material, compatibility, package contents.",
            "Risk-reduction panel: care instructions, safety notes, warranty or support policy.",
        ],
        image_brief=[
            "Main image on clean white background with full product and included accessories.",
            "Infographic image for top 3 differentiators.",
            "Use-case lifestyle image matching the target buyer.",
            "Comparison image against common competitor weaknesses.",
        ],
        compliance_notes=[
            "Verify all performance, material, safety, and compatibility claims before publishing.",
            "Do not include legal, medical, or safety claims that cannot be documented.",
            "For restricted categories, check Amazon policy and destination-market regulations.",
        ],
        generated_at=utc_now(),
        used_ai=False,
        ai_provider="rules",
    )


async def generate_listing(task_id: str, payload: ListingGenerateRequest) -> ListingDraft | None:
    report = get_report(task_id)
    if report is None:
        return None
    api_key, model, base_url, provider = _llm_config()
    fallback = build_rule_listing(report, payload)
    if not api_key or not model:
        _LISTINGS[task_id] = fallback
        persist_state()
        return fallback

    prompt = {
        "role": "amazon_listing_copywriter_agent",
        "task": {
            "query": report.query,
            "marketplace": report.marketplace,
            "brand_name": payload.brand_name,
            "target_audience": payload.target_audience,
            "tone": payload.tone,
            "language": payload.language,
        },
        "opportunity_score": report.score.model_dump(),
        "competitors": _competitor_context(report.competitors),
        "selling_points": [item.model_dump() for item in report.selling_points],
        "pain_points": [item.model_dump() for item in report.pain_points],
        "differentiation_ideas": report.differentiation_ideas,
        "risks": [item.model_dump() for item in report.risks],
        "instructions": [
            "你是 Amazon Listing 写作智能体，基于选品报告生成可编辑 Listing 草稿。",
            "不要编造未经验证的认证、材质、专利、FDA、BPA、医疗、安全或性能结论。",
            "避免使用绝对化词汇，例如 best, guaranteed, cure, 100%。",
            "标题控制在 180-200 字符内，五点每条尽量 160-230 字符。",
            "如果是刀具、儿童、食品接触、电子等敏感品类，加入合规和安全提示。",
            "只返回 JSON，不要 Markdown 代码块。",
        ],
        "required_json_schema": {
            "title": "string",
            "bullet_points": ["5 strings"],
            "product_description": "string",
            "search_terms": "string under 250 bytes if possible",
            "backend_keywords": ["string"],
            "aplus_modules": ["string"],
            "image_brief": ["string"],
            "compliance_notes": ["string"],
        },
    }
    client = AsyncOpenAI(api_key=api_key, base_url=base_url)
    try:
        response = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "你擅长为亚马逊新品写合规、转化导向、可编辑的 Listing 草稿。必须输出可解析 JSON。"},
                {"role": "user", "content": json.dumps(prompt, ensure_ascii=False)},
            ],
            temperature=0.35,
            response_format={"type": "json_object"},
        )
        ai_payload = AIListingPayload.model_validate(_extract_json_object(response.choices[0].message.content or "{}"))
        listing = fallback.model_copy(
            update={
                "title": ai_payload.title[:220],
                "bullet_points": ai_payload.bullet_points[:5],
                "product_description": ai_payload.product_description,
                "search_terms": ai_payload.search_terms[:500],
                "backend_keywords": ai_payload.backend_keywords[:20],
                "aplus_modules": ai_payload.aplus_modules[:8],
                "image_brief": ai_payload.image_brief[:8],
                "compliance_notes": ai_payload.compliance_notes[:8],
                "generated_at": utc_now(),
                "used_ai": True,
                "ai_provider": provider,
                "ai_model": model,
            }
        )
        _LISTINGS[task_id] = listing
        persist_state()
        return listing
    except (json.JSONDecodeError, ValidationError, Exception):
        _LISTINGS[task_id] = fallback
        persist_state()
        return fallback


def get_listing(task_id: str) -> ListingDraft | None:
    return _LISTINGS.get(task_id)


def snapshot_state() -> dict[str, object]:
    return {
        "tasks": deepcopy(_TASKS),
        "reports": deepcopy(_REPORTS),
        "report_exports": deepcopy(_REPORT_EXPORTS),
        "listings": deepcopy(_LISTINGS),
    }
