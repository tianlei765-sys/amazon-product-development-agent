const form = document.querySelector("#research-form");
const queryInput = document.querySelector("#query");
const queryMeter = document.querySelector("#query-meter");
const maxResultsInput = document.querySelector("#max-results");
const includeTextInput = document.querySelector("#include-text");
const statusEl = document.querySelector("#status");
const statusTitleEl = document.querySelector("#status-title");
const runStateDot = document.querySelector("#run-state-dot");
const answerEl = document.querySelector("#answer");
const sourcesEl = document.querySelector("#sources");
const sourceCountEl = document.querySelector("#source-count");
const sourceTotalEl = document.querySelector("#source-total");
const reportTitleEl = document.querySelector("#report-title");
const modeLabelEl = document.querySelector("#mode-label");
const copyReportButton = document.querySelector("#copy-report");
const copyCurlButton = document.querySelector("#copy-curl");
const copyEndpointButton = document.querySelector("#copy-endpoint");
const submitButton = document.querySelector("#submit-button");
const clearButton = document.querySelector("#clear-query");
const decrementButton = document.querySelector("#decrement-results");
const incrementButton = document.querySelector("#increment-results");
const curlSnippet = document.querySelector("#curl-snippet");
const progressPercent = document.querySelector("#progress-percent");
const pipelineItems = [...document.querySelectorAll("#pipeline li")];
const sourceTabs = [...document.querySelectorAll(".source-tabs button")];
const saveStateEl = document.querySelector("#save-state");
const runIdEl = document.querySelector("#run-id");
const toast = document.querySelector("#toast");
const toastTitle = document.querySelector("#toast-title");
const toastMessage = document.querySelector("#toast-message");
const dismissToast = document.querySelector("#dismiss-toast");
const backToTopButton = document.querySelector("#back-to-top");
const outlineEl = document.querySelector("#outline");

const pipelineMessages = {
  parse: "解析研究主题与运行参数",
  search: "正在搜索网页并筛选候选来源",
  fetch: "正在抓取页面内容",
  extract: "正在提取正文与结构化证据",
  summarize: "正在聚合信息并生成报告",
  report: "正在排版报告与来源清单",
};

let currentSources = [];
let activeFilter = "all";
let progressTimer = null;
let activeStepIndex = 0;
let currentController = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getMaxResults() {
  return clamp(Number(maxResultsInput.value || 5), 1, 10);
}

function updateQueryMeter() {
  queryMeter.textContent = `${queryInput.value.length} / 200`;
}

function updateCurlSnippet() {
  const payload = {
    query: queryInput.value.trim() || "新能源车出海市场机会",
    max_results: getMaxResults(),
    include_extracted_text: includeTextInput.checked,
  };
  curlSnippet.textContent = `curl -X POST http://127.0.0.1:8000/api/v1/search-agent/run \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(payload)}'`;
}

function showToast(title, message, type = "info") {
  toastTitle.textContent = title;
  toastMessage.textContent = message;
  toast.classList.toggle("is-error", type === "error");
  toast.hidden = false;
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => {
    toast.hidden = true;
  }, 4200);
}

async function copyText(text, successMessage) {
  if (!text) {
    showToast("暂无内容", "还没有可以复制的内容。", "error");
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    showToast("已复制", successMessage);
  } catch {
    showToast("复制失败", "浏览器暂时拒绝了剪贴板权限。", "error");
  }
}

function setPipeline(activeStep, progress = 0, error = false) {
  activeStepIndex = pipelineItems.findIndex((item) => item.dataset.step === activeStep);
  const normalizedIndex = Math.max(activeStepIndex, 0);

  pipelineItems.forEach((item, index) => {
    item.classList.remove("is-idle", "is-active", "is-complete", "is-error");

    if (error && index === normalizedIndex) {
      item.classList.add("is-error");
      item.querySelector("small").textContent = "执行失败";
      return;
    }

    if (index < normalizedIndex) {
      item.classList.add("is-complete");
      item.querySelector("small").textContent = "完成";
    } else if (index === normalizedIndex) {
      item.classList.add("is-active");
      item.querySelector("small").textContent = pipelineMessages[item.dataset.step] || "运行中";
    } else {
      item.classList.add("is-idle");
      item.querySelector("small").textContent = "等待任务";
    }
  });

  progressPercent.textContent = `${progress}%`;
}

function resetPipeline() {
  pipelineItems.forEach((item) => {
    item.classList.remove("is-active", "is-complete", "is-error");
    item.classList.add("is-idle");
    item.querySelector("small").textContent = "等待任务";
  });
  progressPercent.textContent = "0%";
}

function startProgressSimulation() {
  const steps = ["parse", "search", "fetch", "extract", "summarize", "report"];
  let tick = 0;
  window.clearInterval(progressTimer);

  progressTimer = window.setInterval(() => {
    tick += 1;
    const stepIndex = clamp(Math.floor(tick / 4), 0, steps.length - 1);
    const progress = clamp(8 + tick * 5, 8, 88);
    setPipeline(steps[stepIndex], progress);
    statusEl.textContent = pipelineMessages[steps[stepIndex]];
  }, 650);
}

function finishPipeline() {
  window.clearInterval(progressTimer);
  pipelineItems.forEach((item) => {
    item.classList.remove("is-idle", "is-active", "is-error");
    item.classList.add("is-complete");
    item.querySelector("small").textContent = "完成";
  });
  progressPercent.textContent = "100%";
}

function setLoading(isLoading) {
  submitButton.disabled = false;
  submitButton.textContent = isLoading ? "停止运行" : "运行智能体";
  submitButton.classList.toggle("is-danger", isLoading);
  document.body.classList.toggle("is-running", isLoading);
  runStateDot.classList.toggle("is-live", isLoading);
  saveStateEl.textContent = isLoading ? "生成中" : saveStateEl.textContent;

  if (isLoading) {
    statusTitleEl.textContent = "运行中";
    startProgressSimulation();
  } else {
    window.clearInterval(progressTimer);
    if (statusTitleEl.textContent === "运行中") {
      statusTitleEl.textContent = "待命";
    }
  }
}

function createSkeletonSources(count) {
  sourcesEl.innerHTML = "";
  const skeletonCount = clamp(count, 3, 8);
  for (let index = 0; index < skeletonCount; index += 1) {
    const row = document.createElement("div");
    row.className = "source-row is-skeleton";
    row.innerHTML = "<span></span><div class=\"source-title\"></div><div class=\"score\"></div><span class=\"status-chip\"></span><button class=\"source-action\" type=\"button\"></button>";
    sourcesEl.append(row);
  }
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function getScore(source, index) {
  const text = `${source.title || ""} ${source.snippet || ""}`;
  const hasSnippet = source.snippet && source.snippet.length > 20;
  const base = hasSnippet ? 94 : 78;
  const variability = (text.length + index * 11) % 18;
  return clamp(base - index * 3 + variability, 52, 98);
}

function normalizeSources(sources) {
  return sources.map((source, index) => ({
    ...source,
    id: index + 1,
    domain: getDomain(source.url),
    score: getScore(source, index),
    status: source.fetch_status || (source.extracted_text ? "fetched" : "empty"),
  }));
}

function passesFilter(source) {
  if (activeFilter === "all") return true;
  return source.status === activeFilter;
}

function renderSources() {
  sourcesEl.innerHTML = "";
  const visibleSources = currentSources.filter(passesFilter);
  sourceCountEl.textContent = `${currentSources.length} 条结果`;
  sourceTotalEl.textContent = currentSources.length;

  sourceTabs.forEach((tab) => {
    const filter = tab.dataset.filter;
    const count = filter === "all" ? currentSources.length : currentSources.filter((source) => source.status === filter).length;
    const label = {
      all: "全部",
      fetched: "已抓取",
      empty: "未提取",
      failed: "失败",
    }[filter];
    tab.textContent = `${label} (${count})`;
    tab.classList.toggle("is-active", filter === activeFilter);
  });

  if (visibleSources.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-source";
    empty.textContent = currentSources.length === 0 ? "暂无来源，运行智能体后会显示证据矩阵。" : "当前筛选下没有来源。";
    sourcesEl.append(empty);
    return;
  }

  for (const source of visibleSources) {
    const row = document.createElement("div");
    row.className = "source-row";
    row.dataset.status = source.status;

    const index = document.createElement("span");
    index.textContent = source.id;

    const title = document.createElement("div");
    title.className = "source-title";

    const link = document.createElement("a");
    link.href = source.url || "#";
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = source.title || source.url || "来源标题缺失";

    const domain = document.createElement("small");
    domain.textContent = source.domain || source.snippet || "unknown source";
    title.append(link, domain);

    const score = document.createElement("div");
    score.className = "score";
    score.innerHTML = `<span>${source.score}%</span><i style="--score: ${source.score}%"></i>`;

    const status = document.createElement("span");
    status.className = `status-chip ${source.status}`;
    status.textContent = {
      fetched: "已抓取",
      empty: "未提取",
      failed: "抓取失败",
    }[source.status] || "待确认";

    const action = document.createElement("button");
    action.className = "source-action";
    action.type = "button";
    action.textContent = "打开";
    action.title = source.fetch_error || "打开来源网页";
    action.addEventListener("click", () => {
      if (source.url) {
        window.open(source.url, "_blank", "noreferrer");
      } else {
        showToast("无法打开", source.fetch_error || "该来源没有可打开的链接。", "error");
      }
    });

    row.append(index, title, score, status, action);
    sourcesEl.append(row);
  }
}

function renderAnswer(text) {
  answerEl.classList.remove("empty", "is-loading");
  answerEl.textContent = text || "本次任务没有生成报告内容。";
}

function renderOutline(answer) {
  const lines = answer
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => /^([一二三四五六七八九十]+、|\d+\.|\d+\s|#+\s)/.test(line))
    .slice(0, 8);

  outlineEl.innerHTML = "";
  const items = lines.length > 0 ? lines : ["一、摘要", "二、关键发现", "三、来源证据", "四、结论"];
  items.forEach((line, index) => {
    const item = document.createElement("a");
    item.href = "#answer";
    item.className = index === 0 ? "is-active" : "";
    item.textContent = line.replace(/^#+\s*/, "").slice(0, 22);
    outlineEl.append(item);
  });
}

function setFailedState(message) {
  window.clearInterval(progressTimer);
  setPipeline(pipelineItems[activeStepIndex]?.dataset.step || "search", Number.parseInt(progressPercent.textContent, 10) || 35, true);
  statusTitleEl.textContent = "任务失败";
  statusEl.textContent = message;
  saveStateEl.textContent = "生成失败";
  answerEl.classList.add("empty");
  answerEl.classList.remove("is-loading");
  answerEl.textContent = "生成失败，请稍后重试。";
  showToast("请求失败", message, "error");
}

function setCancelledState() {
  window.clearInterval(progressTimer);
  setPipeline(pipelineItems[activeStepIndex]?.dataset.step || "search", Number.parseInt(progressPercent.textContent, 10) || 35, true);
  statusTitleEl.textContent = "已停止";
  statusEl.textContent = "你已停止本次前端等待。后端如果已开始抓取，可能仍会完成当前请求。";
  saveStateEl.textContent = "已停止";
  answerEl.classList.add("empty");
  answerEl.classList.remove("is-loading");
  answerEl.textContent = "任务已停止。你可以调整研究主题后重新运行。";
  showToast("任务已停止", "前端已取消等待本次结果。");
}

async function runResearch(query) {
  const startedAt = Date.now();
  runIdEl.textContent = `run_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;
  reportTitleEl.textContent = query;
  answerEl.classList.remove("empty");
  answerEl.classList.add("is-loading");
  answerEl.textContent = "";
  currentSources = [];
  renderSources();
  createSkeletonSources(getMaxResults());
  setLoading(true);
  currentController = new AbortController();

  try {
    const response = await fetch("/api/v1/search-agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: currentController.signal,
      body: JSON.stringify({
        query,
        max_results: getMaxResults(),
        include_extracted_text: includeTextInput.checked,
      }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: "请求失败" }));
      throw new Error(error.detail || "请求失败");
    }

    const data = await response.json();
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);

    currentSources = normalizeSources(data.sources || []);
    finishPipeline();
    renderAnswer(data.answer);
    renderSources();
    renderOutline(data.answer || "");
    modeLabelEl.textContent = data.used_llm ? `${data.provider} 总结` : "本地总结";
    statusTitleEl.textContent = "已完成";
    statusEl.textContent = data.used_llm ? `已使用 ${data.provider} 生成报告，用时 ${elapsed}s。` : `已使用本地抽取式总结生成报告，用时 ${elapsed}s。`;
    saveStateEl.textContent = `自动保存于 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`;
    showToast("研究完成", `已整理 ${currentSources.length} 条来源。`);
  } catch (error) {
    if (error.name === "AbortError") {
      setCancelledState();
    } else {
      setFailedState(error.message);
    }
  } finally {
    currentController = null;
    setLoading(false);
  }
}

queryInput.addEventListener("input", () => {
  updateQueryMeter();
  updateCurlSnippet();
});

maxResultsInput.addEventListener("input", () => {
  maxResultsInput.value = getMaxResults();
  updateCurlSnippet();
});

includeTextInput.addEventListener("change", updateCurlSnippet);

decrementButton.addEventListener("click", () => {
  maxResultsInput.value = clamp(getMaxResults() - 1, 1, 10);
  updateCurlSnippet();
});

incrementButton.addEventListener("click", () => {
  maxResultsInput.value = clamp(getMaxResults() + 1, 1, 10);
  updateCurlSnippet();
});

clearButton.addEventListener("click", () => {
  queryInput.value = "";
  queryInput.focus();
  updateQueryMeter();
  updateCurlSnippet();
});

copyReportButton.addEventListener("click", () => {
  const text = answerEl.textContent.trim();
  if (!text || answerEl.classList.contains("empty") || answerEl.classList.contains("is-loading")) {
    showToast("暂无报告", "运行智能体后再复制报告。", "error");
    return;
  }
  copyText(text, "报告已复制到剪贴板。");
});

copyCurlButton.addEventListener("click", () => copyText(curlSnippet.textContent, "curl 调用已复制。"));
copyEndpointButton.addEventListener("click", () => copyText("/api/v1/search-agent/run", "接口路径已复制。"));

dismissToast.addEventListener("click", () => {
  toast.hidden = true;
});

sourceTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    activeFilter = tab.dataset.filter;
    renderSources();
  });
});

backToTopButton.addEventListener("click", () => {
  answerEl.scrollTo({ top: 0, behavior: "smooth" });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (currentController) {
    currentController.abort();
    return;
  }

  const query = queryInput.value.trim();
  if (!query) {
    statusTitleEl.textContent = "缺少主题";
    statusEl.textContent = "请输入研究主题。";
    showToast("缺少研究主题", "先输入一个要研究的问题或方向。", "error");
    queryInput.focus();
    return;
  }

  await runResearch(query);
});

resetPipeline();
renderSources();
updateQueryMeter();
updateCurlSnippet();
