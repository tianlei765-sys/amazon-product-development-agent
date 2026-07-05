from typing import Literal

from pydantic import BaseModel, Field


class ResearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=200)
    max_results: int = Field(default=5, ge=1, le=10)
    include_extracted_text: bool = Field(
        default=False,
        description="Whether to include fetched page text in the API response.",
    )


class SearchSource(BaseModel):
    title: str
    url: str
    snippet: str = ""
    extracted_text: str = ""
    fetch_status: str = "pending"
    fetch_error: str = ""


class ResearchResponse(BaseModel):
    query: str
    answer: str
    sources: list[SearchSource]
    used_llm: bool
    provider: str


class AgentInfo(BaseModel):
    name: str
    version: str
    provider: str
    model: str
    run_endpoint: str
    method: str
    request_example: ResearchRequest


Marketplace = Literal["US", "UK", "DE", "JP"]
TaskStatus = Literal["pending", "collecting", "analyzing", "completed", "failed", "cancelled"]
RiskLevel = Literal["low", "medium", "high"]
ExportFormat = Literal["markdown", "pdf", "word"]


class AmazonAgentInfo(BaseModel):
    name: str = "amazon-product-development-agent"
    version: str = "0.1.0"
    description: str
    mock_data: bool = True
    task_endpoint: str = "/api/v1/amazon-agent/tasks"
    supported_marketplaces: list[Marketplace] = ["US", "UK", "DE", "JP"]
    workflow_steps: list[str]


class AmazonAnalysisRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=2000)
    marketplace: Marketplace = "US"
    max_results: int = Field(default=20, ge=10, le=30)
    source_type: Literal["keyword", "asin", "amazon_url", "unknown"] = "keyword"
    use_live_data: bool = Field(
        default=False,
        description="When true, run the Playwright collector against public Amazon pages. If blocked, the task returns partial data and warnings.",
    )
    deep_collect: bool = Field(
        default=True,
        description="When true, open product detail pages to enrich BSR and variant data. Slower but more complete.",
    )


class AmazonTaskCreated(BaseModel):
    task_id: str
    status: TaskStatus
    status_url: str
    report_url: str
    mock_data: bool = True


class AnalysisStep(BaseModel):
    order: int
    name: str
    status: Literal["pending", "running", "completed", "failed"] = "pending"
    progress: int = Field(default=0, ge=0, le=100)
    message: str = ""


class AmazonTaskStatus(BaseModel):
    task_id: str
    query: str
    marketplace: Marketplace
    max_results: int
    source_type: Literal["keyword", "asin", "amazon_url", "unknown"] = "keyword"
    deep_collect: bool = True
    status: TaskStatus
    progress: int = Field(ge=0, le=100)
    current_step: str
    logs: list[str]
    steps: list[AnalysisStep]
    created_at: str
    updated_at: str
    completed_at: str | None = None
    error: str | None = None
    mock_data: bool = True
    data_source: Literal["mock", "playwright_live", "firecrawl_live"] = "mock"
    collection_warnings: list[str] = []
    ai_provider: str = "rules"
    used_ai: bool = False


class CompetitorProduct(BaseModel):
    asin: str
    title: str
    brand: str
    price: float
    rating: float
    review_count: int
    bsr: int | None = None
    variant_count: int | None = None
    coupon: str
    image_url: str
    product_url: str
    opportunity_score: int
    opportunity_tags: list[str]
    risk_tags: list[str]
    source: str = "mock_amazon_search_result"


class ReviewPainPoint(BaseModel):
    name: str
    frequency_percent: int
    severity: RiskLevel
    complaint_summary: str
    improvement_suggestion: str
    example_asins: list[str]


class SellingPoint(BaseModel):
    name: str
    heat: int
    competitor_count: int


class ScoreDimension(BaseModel):
    name: str
    weight_percent: int
    score: int
    rationale: str


class OpportunityScore(BaseModel):
    total_score: int
    grade: str
    recommendation: str
    dimensions: list[ScoreDimension]


class ProfitInput(BaseModel):
    target_price: float = Field(default=27.99, gt=0)
    sourcing_cost: float = Field(default=7.6, ge=0)
    first_leg_shipping: float = Field(default=1.45, ge=0)
    fba_fee: float = Field(default=4.2, ge=0)
    referral_fee_percent: float = Field(default=15, ge=0, le=50)
    ad_acos_percent: float = Field(default=18, ge=0, le=80)
    return_rate_percent: float = Field(default=4, ge=0, le=50)


class ProfitResult(BaseModel):
    input: ProfitInput
    gross_profit: float
    gross_margin_percent: float
    net_profit: float
    net_margin_percent: float
    breakeven_price: float
    suggested_price_range: str


class RiskInsight(BaseModel):
    type: str
    level: RiskLevel
    description: str
    mitigation: str
    uncertainty_note: str = "仅作风险提示，不构成法律、合规或知识产权结论。"


class ReportSection(BaseModel):
    title: str
    content: str


class AgentInsight(BaseModel):
    agent_id: str
    name: str
    role: str
    status: Literal["completed", "fallback", "failed"] = "completed"
    confidence: int = Field(default=70, ge=0, le=100)
    summary: str
    findings: list[str] = []
    recommendations: list[str] = []
    warnings: list[str] = []
    evidence: list[str] = []


class OpportunityReport(BaseModel):
    task_id: str
    query: str
    marketplace: Marketplace
    generated_at: str
    score: OpportunityScore
    key_metrics: dict[str, str | int | float]
    competitors: list[CompetitorProduct]
    pain_points: list[ReviewPainPoint]
    selling_points: list[SellingPoint]
    profit: ProfitResult
    risks: list[RiskInsight]
    differentiation_ideas: list[str]
    report_markdown: str
    sections: list[ReportSection]
    data_quality_notes: list[str]
    mock_data: bool = True
    data_source: Literal["mock", "playwright_live", "firecrawl_live"] = "mock"
    collection_warnings: list[str] = []
    used_ai: bool = False
    ai_provider: str = "rules"
    ai_model: str = ""
    agent_insights: list[AgentInsight] = []
    decision_trace: list[str] = []


class TaskHistoryItem(BaseModel):
    task_id: str
    query: str
    marketplace: Marketplace
    created_at: str
    status: TaskStatus
    score: int | None = None
    grade: str | None = None
    report_url: str
    export_status: str = "not_exported"


class ReportUpdateRequest(BaseModel):
    report_markdown: str = Field(..., min_length=10, max_length=20000)


class ReportUpdateResponse(BaseModel):
    task_id: str
    saved: bool
    updated_at: str


class ExportRequest(BaseModel):
    format: ExportFormat = "markdown"


class ExportResponse(BaseModel):
    task_id: str
    format: ExportFormat
    filename: str
    content_type: str
    content: str
    download_url: str = ""
    note: str


class ListingGenerateRequest(BaseModel):
    brand_name: str = Field(default="Your Brand", max_length=80)
    target_audience: str = Field(default="Amazon shoppers", max_length=200)
    tone: Literal["professional", "premium", "practical", "outdoor", "giftable"] = "professional"
    language: Literal["en", "zh"] = "en"


class ListingDraft(BaseModel):
    task_id: str
    query: str
    marketplace: Marketplace
    title: str
    bullet_points: list[str]
    product_description: str
    search_terms: str
    backend_keywords: list[str]
    aplus_modules: list[str]
    image_brief: list[str]
    compliance_notes: list[str]
    generated_at: str
    used_ai: bool = False
    ai_provider: str = "rules"
    ai_model: str = ""
