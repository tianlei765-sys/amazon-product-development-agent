from openai import AsyncOpenAI

from app.config import settings
from app.schemas import SearchSource


def _local_summary(query: str, sources: list[SearchSource]) -> str:
    lines = [
        f"# {query} 网页调研报告",
        "",
        "## 核心发现",
    ]

    for index, source in enumerate(sources, start=1):
        text = source.extracted_text or source.snippet
        preview = text[:260].strip()
        if preview:
            lines.append(f"{index}. {source.title}: {preview}")

    lines.extend(["", "## 来源"])
    for index, source in enumerate(sources, start=1):
        lines.append(f"{index}. {source.title} - {source.url}")

    lines.extend(
        [
            "",
            "提示：当前未配置可用的模型 API Key，所以使用的是本地抽取式总结。配置 DEEPSEEK_API_KEY 后可生成更完整的分析报告。",
        ]
    )
    return "\n".join(lines)


def _llm_config() -> tuple[str | None, str | None, str | None]:
    if settings.llm_provider == "openai":
        return settings.openai_api_key, settings.openai_model, None

    if settings.deepseek_api_key:
        return settings.deepseek_api_key, settings.deepseek_model, settings.deepseek_base_url

    if settings.openai_api_key:
        return settings.openai_api_key, settings.openai_model, None

    return None, None, None


async def summarize(query: str, sources: list[SearchSource]) -> tuple[str, bool, str]:
    api_key, model, base_url = _llm_config()
    if not api_key or not model:
        return _local_summary(query, sources), False, "local"

    readable_sources = [source for source in sources if source.extracted_text or source.snippet]
    if not readable_sources:
        return _local_summary(query, sources), False, "local"

    context_blocks = []
    for index, source in enumerate(readable_sources, start=1):
        text = source.extracted_text or source.snippet
        context_blocks.append(
            f"[{index}] {source.title}\nURL: {source.url}\n内容摘要材料:\n{text[:2500]}"
        )

    prompt = f"""
你是一个严谨的网页搜索研究智能体。请基于给定网页材料回答用户主题。

用户主题：{query}

要求：
1. 先给出 4-6 条核心结论。
2. 再给出结构化分析。
3. 标注来源编号，例如 [1]、[2]。
4. 不要编造材料里没有的信息。
5. 最后列出还需要进一步搜索验证的问题。

网页材料：
{chr(10).join(context_blocks)}
"""

    provider = settings.llm_provider if settings.llm_provider in {"deepseek", "openai"} else "deepseek"
    client = AsyncOpenAI(api_key=api_key, base_url=base_url)
    try:
        response = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "你擅长把网页搜索结果整理成可靠、可追溯的中文研究报告。"},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )
    except Exception:
        return _local_summary(query, sources), False, "local_fallback"

    return response.choices[0].message.content or "", True, provider
