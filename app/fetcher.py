import re
from dataclasses import dataclass

import httpx
from bs4 import BeautifulSoup

from app.config import settings


NOISE_TAGS = ["script", "style", "nav", "footer", "header", "aside", "form", "noscript", "svg"]


@dataclass(frozen=True)
class FetchResult:
    text: str
    status: str
    error: str = ""


def _clean_text(text: str) -> str:
    text = re.sub(r"\s+", " ", text)
    return text.strip()


async def fetch_page(url: str) -> FetchResult:
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"
    }

    try:
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds, follow_redirects=True) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
    except httpx.HTTPError as exc:
        return FetchResult(text="", status="failed", error=str(exc))

    content_type = response.headers.get("content-type", "")
    if "text/html" not in content_type:
        return FetchResult(text="", status="empty", error=f"Unsupported content type: {content_type or 'unknown'}")

    soup = BeautifulSoup(response.text, "html.parser")
    for tag in soup.select(",".join(NOISE_TAGS)):
        tag.decompose()

    article = soup.find("article") or soup.find("main") or soup.body
    if not article:
        return FetchResult(text="", status="empty", error="No readable page body found")

    paragraphs = [_clean_text(p.get_text(" ", strip=True)) for p in article.find_all(["p", "h1", "h2", "h3", "li"])]
    useful = [p for p in paragraphs if len(p) >= 40]
    text = "\n".join(useful)[:6000]
    if not text:
        return FetchResult(text="", status="empty", error="No useful article text extracted")

    return FetchResult(text=text, status="fetched")


async def fetch_page_text(url: str) -> str:
    result = await fetch_page(url)
    return result.text
