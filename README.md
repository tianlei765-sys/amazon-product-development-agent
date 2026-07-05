# Web Search Agent

一个可运行的网页搜索智能体框架：输入研究主题，自动搜索网页、抓取内容、整理来源，并生成结构化研究报告。

## 功能

- DuckDuckGo 网页搜索，无需搜索 API Key
- 自动抓取网页正文
- 无模型 API Key 时使用本地抽取式总结
- 配置 `DEEPSEEK_API_KEY` 后使用 DeepSeek 生成更自然的报告
- FastAPI 后端 + 原生 HTML 前端

## 启动

```bash
cd web-search-agent
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

然后打开：

```text
http://127.0.0.1:8000
```

## 可选：接入 DeepSeek

编辑 `.env`：

```bash
LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=你的_key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

重启服务后，报告会自动使用大模型总结。

## API 调用

查看智能体信息：

```bash
curl http://127.0.0.1:8000/api/v1/search-agent
```

运行搜索智能体：

```bash
curl -X POST http://127.0.0.1:8000/api/v1/search-agent/run \
  -H "Content-Type: application/json" \
  -d '{"query":"AI 智能体框架","max_results":5,"include_extracted_text":false}'
```

Python 调用：

```python
import requests

response = requests.post(
    "http://127.0.0.1:8000/api/v1/search-agent/run",
    json={
        "query": "AI 智能体框架",
        "max_results": 5,
        "include_extracted_text": False,
    },
    timeout=60,
)
print(response.json()["answer"])
```

## 亚马逊产品开发智能体 API

后端已按 `docs/amazon-product-development-agent-prd.md` 增加 MVP 级业务接口。当前版本使用稳定 `mock data`，用于前端联调、作品集 Demo 和后续接入真实 Amazon 采集器前的接口定型。

启动后端：

```bash
cd web-search-agent
source .venv/bin/activate
uvicorn app.main:app --reload --port 8001
```

查看智能体信息：

```bash
curl http://127.0.0.1:8001/api/v1/amazon-agent
```

创建分析任务：

```bash
curl -X POST http://127.0.0.1:8001/api/v1/amazon-agent/tasks \
  -H "Content-Type: application/json" \
  -d '{"query":"insulated water bottle","marketplace":"US","max_results":20}'
```

查询任务状态：

```bash
curl http://127.0.0.1:8001/api/v1/amazon-agent/tasks/{task_id}
```

获取机会分析报告：

```bash
curl http://127.0.0.1:8001/api/v1/amazon-agent/tasks/{task_id}/report
```

导出报告内容：

```bash
curl -X POST http://127.0.0.1:8001/api/v1/amazon-agent/tasks/{task_id}/export \
  -H "Content-Type: application/json" \
  -d '{"format":"markdown"}'
```

重新计算利润：

```bash
curl -X POST http://127.0.0.1:8001/api/v1/amazon-agent/profit \
  -H "Content-Type: application/json" \
  -d '{"target_price":29.99,"sourcing_cost":8.1,"first_leg_shipping":1.6,"fba_fee":4.4,"referral_fee_percent":15,"ad_acos_percent":18,"return_rate_percent":4}'
```

核心端点：

```text
GET    /api/v1/amazon-agent
POST   /api/v1/amazon-agent/tasks
GET    /api/v1/amazon-agent/tasks
GET    /api/v1/amazon-agent/tasks/{task_id}
POST   /api/v1/amazon-agent/tasks/{task_id}/retry
GET    /api/v1/amazon-agent/tasks/{task_id}/report
PATCH  /api/v1/amazon-agent/tasks/{task_id}/report
POST   /api/v1/amazon-agent/tasks/{task_id}/export
POST   /api/v1/amazon-agent/profit
```

说明：合规和侵权分析只作为风险提示，不输出确定性法律结论。真实采集接入后，应把价格、评分、评论数等关键字段绑定到可追溯来源。

## 项目结构

```text
web-search-agent/
  app/
    amazon_agent.py   亚马逊产品开发智能体 mock 任务、评分、利润和报告服务
    agent.py          智能体主流程
    config.py         配置
    fetcher.py        网页抓取和正文抽取
    main.py           FastAPI 入口
    schemas.py        请求/响应数据结构
    search.py         搜索工具
    summarizer.py     本地/LLM 总结器
    static/           前端页面
```
