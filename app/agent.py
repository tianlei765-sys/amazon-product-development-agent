import asyncio

from app.config import settings
from app.fetcher import fetch_page
from app.schemas import ResearchResponse, SearchSource
from app.search import search_web
from app.summarizer import summarize


async def run_research_agent(query: str, max_results: int | None = None) -> ResearchResponse:
    limit = max_results or settings.max_search_results
    sources = await search_web(query, limit)

    fetched_pages = await asyncio.gather(*(fetch_page(source.url) for source in sources))
    enriched_sources: list[SearchSource] = []
    for source, page in zip(sources, fetched_pages, strict=False):
        enriched_sources.append(
            source.model_copy(
                update={
                    "extracted_text": page.text,
                    "fetch_status": page.status,
                    "fetch_error": page.error,
                }
            )
        )

    answer, used_llm, provider = await summarize(query, enriched_sources)
    return ResearchResponse(
        query=query,
        answer=answer,
        sources=enriched_sources,
        used_llm=used_llm,
        provider=provider,
    )
