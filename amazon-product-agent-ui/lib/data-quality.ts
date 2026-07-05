export type QualityCompetitor = {
  bsr?: number | null;
  variant_count?: number | null;
};

export type QualityReportInput = {
  data_source?: "mock" | "playwright_live" | "firecrawl_live";
  mock_data?: boolean;
  collection_warnings?: string[];
  competitors?: QualityCompetitor[];
};

export type DataQualitySummary = {
  status: "live" | "partial" | "mock" | "empty";
  totalCompetitors: number;
  bsrCaptured: number;
  variantCaptured: number;
  bsrCoveragePercent: number;
  variantCoveragePercent: number;
  detailPagesOpened: number | null;
  detailPagesReadable: number | null;
  warningCount: number;
  recommendedAction: string;
};

function coverage(captured: number, total: number) {
  return total ? Math.round((captured / total) * 100) : 0;
}

function parseDetailPages(warnings: string[]) {
  const text = warnings.join("\n");
  const match = text.match(/opened\s+(\d+)\s+product pages,\s+(\d+)\s+readable/i);
  if (!match) return { opened: null, readable: null };
  return { opened: Number(match[1]), readable: Number(match[2]) };
}

export function summarizeDataQuality(report: QualityReportInput | null): DataQualitySummary {
  const competitors = report?.competitors || [];
  const warnings = report?.collection_warnings || [];
  const totalCompetitors = competitors.length;
  const bsrCaptured = competitors.filter((item) => Number(item.bsr || 0) > 0).length;
  const variantCaptured = competitors.filter((item) => Number(item.variant_count || 0) > 0).length;
  const detailPages = parseDetailPages(warnings);
  const isMock = Boolean(report && (report.mock_data || !["playwright_live", "firecrawl_live"].includes(report.data_source || "")));
  const status =
    isMock
      ? "mock"
      : totalCompetitors === 0
        ? "empty"
        : bsrCaptured === totalCompetitors && variantCaptured === totalCompetitors
          ? "live"
          : "partial";

  let recommendedAction = "数据可用于初步判断";
  if (status === "empty") recommendedAction = "重新运行实时采集";
  if (status === "mock") recommendedAction = "运行实时采集";
  if (status === "partial") recommendedAction = "深度补采 BSR/变体";

  return {
    status,
    totalCompetitors,
    bsrCaptured,
    variantCaptured,
    bsrCoveragePercent: coverage(bsrCaptured, totalCompetitors),
    variantCoveragePercent: coverage(variantCaptured, totalCompetitors),
    detailPagesOpened: detailPages.opened,
    detailPagesReadable: detailPages.readable,
    warningCount: warnings.filter(Boolean).length,
    recommendedAction,
  };
}
