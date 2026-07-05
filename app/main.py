from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.amazon_agent import (
    WORKFLOW_STEPS,
    EXPORT_DIR,
    calculate_profit,
    cancel_task,
    create_task,
    export_report,
    export_content_type,
    export_filename,
    generate_listing,
    get_listing,
    get_report,
    get_task,
    list_history,
    retry_task,
    run_task,
    save_report,
)
from app.agent import run_research_agent
from app.config import settings
from app.schemas import (
    AgentInfo,
    AmazonAgentInfo,
    AmazonAnalysisRequest,
    AmazonTaskCreated,
    AmazonTaskStatus,
    ExportRequest,
    ExportResponse,
    ListingDraft,
    ListingGenerateRequest,
    OpportunityReport,
    ProfitInput,
    ProfitResult,
    ReportUpdateRequest,
    ReportUpdateResponse,
    ResearchRequest,
    ResearchResponse,
    TaskHistoryItem,
)


app = FastAPI(
    title="Amazon Product Development Agent API",
    version="0.1.0",
    description="Web search agent plus PRD-aligned Amazon product opportunity analysis endpoints.",
)
cors_origins = [origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials="*" not in cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory="app/static"), name="static")


@app.get("/", response_class=HTMLResponse)
async def index() -> str:
    return """
    <!doctype html>
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Amazon Product Development Agent API</title>
        <style>
          body {
            margin: 0;
            min-height: 100vh;
            font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            color: #e5edf7;
            background:
              radial-gradient(circle at 12% 10%, rgba(45, 226, 230, .18), transparent 28rem),
              radial-gradient(circle at 88% 3%, rgba(139, 92, 246, .18), transparent 30rem),
              #070b14;
          }
          main {
            max-width: 980px;
            margin: 0 auto;
            padding: 72px 24px;
          }
          .badge {
            display: inline-flex;
            border: 1px solid rgba(45, 226, 230, .28);
            background: rgba(45, 226, 230, .1);
            color: #a5f3fc;
            border-radius: 999px;
            padding: 8px 12px;
            font-size: 13px;
          }
          h1 {
            margin: 22px 0 14px;
            font-size: clamp(36px, 7vw, 72px);
            line-height: 1.02;
            letter-spacing: 0;
          }
          p {
            color: #a7b3c7;
            font-size: 18px;
            line-height: 1.8;
            max-width: 760px;
          }
          .grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 14px;
            margin-top: 34px;
          }
          a.card {
            display: block;
            padding: 18px;
            border: 1px solid rgba(148, 163, 184, .18);
            border-radius: 12px;
            background: rgba(15, 23, 42, .62);
            color: white;
            text-decoration: none;
            box-shadow: 0 24px 80px rgba(0, 0, 0, .28);
          }
          a.card:hover {
            border-color: rgba(45, 226, 230, .52);
            transform: translateY(-2px);
          }
          .label {
            color: #94a3b8;
            font-size: 13px;
            margin-bottom: 8px;
          }
          code {
            color: #67e8f9;
            word-break: break-all;
          }
        </style>
      </head>
      <body>
        <main>
          <span class="badge">Mock data · PRD-aligned MVP backend</span>
          <h1>亚马逊产品开发智能体 API</h1>
          <p>
            当前后端已切换为 Amazon Product Development Agent：支持创建分析任务、查询进度、获取机会报告、
            利润测算、风险提示和报告导出。旧的网页搜索页面仍保留在 <code>/static/index.html</code>，用于兼容原功能。
          </p>
          <div class="grid">
            <a class="card" href="http://127.0.0.1:3000/">
              <div class="label">前端 Demo</div>
              打开 Next.js 看板界面
            </a>
            <a class="card" href="/docs">
              <div class="label">API Docs</div>
              查看 Swagger 接口文档
            </a>
            <a class="card" href="/api/v1/amazon-agent">
              <div class="label">Agent Info</div>
              查看智能体元信息
            </a>
            <a class="card" href="/api/v1/amazon-agent/tasks">
              <div class="label">Task History</div>
              查看历史分析任务
            </a>
          </div>
        </main>
      </body>
    </html>
    """


@app.post("/api/research", response_model=ResearchResponse)
async def research(payload: ResearchRequest) -> ResearchResponse:
    return await run_agent(payload)


@app.get("/api/v1/search-agent", response_model=AgentInfo)
async def agent_info() -> AgentInfo:
    return AgentInfo(
        name="web-search-agent",
        version="0.1.0",
        provider=settings.llm_provider if settings.deepseek_api_key or settings.openai_api_key else "local",
        model=settings.deepseek_model if settings.llm_provider == "deepseek" else settings.openai_model,
        run_endpoint="/api/v1/search-agent/run",
        method="POST",
        request_example=ResearchRequest(
            query="2026 年跨境电商选品趋势",
            max_results=5,
            include_extracted_text=False,
        ),
    )


@app.post("/api/v1/search-agent/run", response_model=ResearchResponse)
async def run_agent(payload: ResearchRequest) -> ResearchResponse:
    try:
        result = await run_research_agent(payload.query, payload.max_results)
        if payload.include_extracted_text:
            return result

        sources = [
            source.model_copy(update={"extracted_text": ""})
            for source in result.sources
        ]
        return result.model_copy(update={"sources": sources})
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/v1/amazon-agent", response_model=AmazonAgentInfo)
async def amazon_agent_info() -> AmazonAgentInfo:
    return AmazonAgentInfo(
        description="面向跨境电商团队的 Amazon 产品机会分析智能体。当前 MVP 使用稳定 mock data，接口结构按 PRD 预留真实采集与 AI 分析接入点。",
        workflow_steps=WORKFLOW_STEPS,
    )


@app.post("/api/v1/amazon-agent/tasks", response_model=AmazonTaskCreated)
async def create_amazon_task(payload: AmazonAnalysisRequest, background_tasks: BackgroundTasks) -> AmazonTaskCreated:
    task = create_task(payload)
    background_tasks.add_task(run_task, task.task_id)
    return AmazonTaskCreated(
        task_id=task.task_id,
        status=task.status,
        status_url=f"/api/v1/amazon-agent/tasks/{task.task_id}",
        report_url=f"/api/v1/amazon-agent/tasks/{task.task_id}/report",
        mock_data=task.mock_data,
    )


@app.get("/api/v1/amazon-agent/tasks", response_model=list[TaskHistoryItem])
async def amazon_task_history() -> list[TaskHistoryItem]:
    return list_history()


@app.get("/api/v1/amazon-agent/tasks/{task_id}", response_model=AmazonTaskStatus)
async def amazon_task_status(task_id: str) -> AmazonTaskStatus:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@app.post("/api/v1/amazon-agent/tasks/{task_id}/retry", response_model=AmazonTaskCreated)
async def retry_amazon_task(task_id: str, background_tasks: BackgroundTasks) -> AmazonTaskCreated:
    task = retry_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    background_tasks.add_task(run_task, task.task_id)
    return AmazonTaskCreated(
        task_id=task.task_id,
        status=task.status,
        status_url=f"/api/v1/amazon-agent/tasks/{task.task_id}",
        report_url=f"/api/v1/amazon-agent/tasks/{task.task_id}/report",
        mock_data=task.mock_data,
    )


@app.post("/api/v1/amazon-agent/tasks/{task_id}/cancel", response_model=AmazonTaskStatus)
async def cancel_amazon_task(task_id: str) -> AmazonTaskStatus:
    task = cancel_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@app.get("/api/v1/amazon-agent/tasks/{task_id}/report", response_model=OpportunityReport)
async def amazon_report(task_id: str) -> OpportunityReport:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.status != "completed":
        raise HTTPException(status_code=409, detail=f"Task is not completed yet: {task.status}")
    report = get_report(task_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    return report


@app.patch("/api/v1/amazon-agent/tasks/{task_id}/report", response_model=ReportUpdateResponse)
async def update_amazon_report(task_id: str, payload: ReportUpdateRequest) -> ReportUpdateResponse:
    report = save_report(task_id, payload.report_markdown)
    if report is None:
        raise HTTPException(status_code=404, detail="Completed report not found")
    return ReportUpdateResponse(task_id=task_id, saved=True, updated_at=report.generated_at)


@app.post("/api/v1/amazon-agent/tasks/{task_id}/export", response_model=ExportResponse)
async def export_amazon_report(task_id: str, payload: ExportRequest) -> ExportResponse:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.status != "completed":
        raise HTTPException(status_code=409, detail=f"Task is not completed yet: {task.status}")
    exported = export_report(task_id, payload)
    if exported is None:
        raise HTTPException(status_code=404, detail="Report not found")
    return exported


@app.get("/api/v1/amazon-agent/tasks/{task_id}/exports/{export_format}")
async def download_amazon_report_export(task_id: str, export_format: str) -> FileResponse:
    if export_format not in {"markdown", "pdf", "word"}:
        raise HTTPException(status_code=404, detail="Export format not found")
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    payload = ExportRequest(format=export_format)  # type: ignore[arg-type]
    exported = export_report(task_id, payload)
    if exported is None:
        raise HTTPException(status_code=404, detail="Report not found")
    filename = export_filename(task_id, export_format)
    file_path = EXPORT_DIR / filename
    return FileResponse(
        path=file_path,
        media_type=export_content_type(export_format),
        filename=filename,
    )


@app.get("/api/v1/amazon-agent/tasks/{task_id}/listing", response_model=ListingDraft)
async def amazon_listing(task_id: str) -> ListingDraft:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.status != "completed":
        raise HTTPException(status_code=409, detail=f"Task is not completed yet: {task.status}")
    listing = get_listing(task_id)
    if listing is None:
        raise HTTPException(status_code=404, detail="Listing draft not generated yet")
    return listing


@app.post("/api/v1/amazon-agent/tasks/{task_id}/listing", response_model=ListingDraft)
async def create_amazon_listing(task_id: str, payload: ListingGenerateRequest) -> ListingDraft:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.status != "completed":
        raise HTTPException(status_code=409, detail=f"Task is not completed yet: {task.status}")
    listing = await generate_listing(task_id, payload)
    if listing is None:
        raise HTTPException(status_code=404, detail="Completed report not found")
    return listing


@app.post("/api/v1/amazon-agent/profit", response_model=ProfitResult)
async def amazon_profit(payload: ProfitInput) -> ProfitResult:
    return calculate_profit(payload)
