from urllib.parse import parse_qs, quote_plus, unquote, urlparse

import httpx
from bs4 import BeautifulSoup

from app.config import settings
from app.schemas import SearchSource


DUCKDUCKGO_HTML_URL = "https://html.duckduckgo.com/html/"
DUCKDUCKGO_LITE_URL = "https://lite.duckduckgo.com/lite/"


def _decode_duckduckgo_url(raw_url: str) -> str:
    if raw_url.startswith("//"):
        raw_url = f"https:{raw_url}"

    parsed = urlparse(raw_url)
    params = parse_qs(parsed.query)
    if "uddg" in params:
        return unquote(params["uddg"][0])

    return raw_url


async def search_web(query: str, max_results: int) -> list[SearchSource]:
    url = f"{DUCKDUCKGO_LITE_URL}?q={quote_plus(query)}"
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"
    }

    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds, follow_redirects=True) as client:
        response = await client.get(url, headers=headers)
        response.raise_for_status()

    soup = BeautifulSoup(response.text, "html.parser")
    results: list[SearchSource] = []

    for link in soup.select("a"):
        title = link.get_text(" ", strip=True)
        result_url = _decode_duckduckgo_url(link.get("href", ""))
        if not title or not result_url.startswith("http"):
            continue

        parsed_url = urlparse(result_url)
        if "duckduckgo.com" in parsed_url.netloc:
            continue

        results.append(SearchSource(title=title, url=result_url, snippet=""))

        if len(results) >= max_results:
            break

    return results
