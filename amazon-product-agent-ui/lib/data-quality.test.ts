import test from "node:test";
import assert from "node:assert/strict";

import { summarizeDataQuality } from "./data-quality.ts";

test("summarizeDataQuality reports live coverage and detail-page readability", () => {
  const summary = summarizeDataQuality({
    data_source: "playwright_live",
    mock_data: false,
    collection_warnings: ["BSR detail enrichment: opened 10 product pages, 4 readable."],
    competitors: [
      { bsr: 1200, variant_count: 5 },
      { bsr: null, variant_count: null },
      { bsr: 3200, variant_count: null }
    ]
  });

  assert.equal(summary.status, "partial");
  assert.equal(summary.totalCompetitors, 3);
  assert.equal(summary.bsrCoveragePercent, 67);
  assert.equal(summary.variantCoveragePercent, 33);
  assert.equal(summary.detailPagesOpened, 10);
  assert.equal(summary.detailPagesReadable, 4);
});

test("summarizeDataQuality recommends live collection for mock reports", () => {
  const summary = summarizeDataQuality({
    data_source: "mock",
    mock_data: true,
    collection_warnings: [],
    competitors: []
  });

  assert.equal(summary.status, "mock");
  assert.equal(summary.recommendedAction, "运行实时采集");
});
