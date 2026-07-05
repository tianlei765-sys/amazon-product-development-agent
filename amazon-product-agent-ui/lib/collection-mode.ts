export type CollectionMode = "fast" | "deep";

export type AnalysisPayloadInput = {
  query: string;
  marketplace: string;
  maxResults: string | number;
  sourceType: "keyword" | "asin" | "amazon_url" | "unknown";
  collectionMode: CollectionMode;
};

export function createAnalysisPayload(input: AnalysisPayloadInput) {
  return {
    query: input.query,
    marketplace: input.marketplace,
    max_results: Number(input.maxResults),
    source_type: input.sourceType,
    use_live_data: true,
    deep_collect: input.collectionMode === "deep"
  };
}

export function createDeepEnrichmentPayload(input: Omit<AnalysisPayloadInput, "collectionMode">) {
  return createAnalysisPayload({ ...input, collectionMode: "deep" });
}

export function collectionModeLabel(mode: CollectionMode) {
  return mode === "deep" ? "深度补采 BSR / 变体" : "快速采集搜索页";
}

export function collectionModeHint(mode: CollectionMode) {
  return mode === "deep"
    ? "会进入商品主页补采 BSR 与变体，数据更完整但速度更慢。"
    : "先采集搜索页公开字段，速度更快；BSR 与变体可能显示未采集。";
}
