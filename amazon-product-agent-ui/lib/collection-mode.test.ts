import test from "node:test";
import assert from "node:assert/strict";

import { createAnalysisPayload, createDeepEnrichmentPayload } from "./collection-mode.ts";

test("createAnalysisPayload sends fast mode as shallow collection", () => {
  const payload = createAnalysisPayload({
    query: "knife",
    marketplace: "US",
    maxResults: "10",
    sourceType: "keyword",
    collectionMode: "fast"
  });

  assert.equal(payload.deep_collect, false);
});

test("createAnalysisPayload sends deep mode as detail-page enrichment", () => {
  const payload = createAnalysisPayload({
    query: "knife",
    marketplace: "US",
    maxResults: "10",
    sourceType: "keyword",
    collectionMode: "deep"
  });

  assert.equal(payload.deep_collect, true);
});

test("createDeepEnrichmentPayload always requests detail-page enrichment for the active report", () => {
  const payload = createDeepEnrichmentPayload({
    query: "kitchen knife",
    marketplace: "US",
    maxResults: 10,
    sourceType: "keyword"
  });

  assert.equal(payload.query, "kitchen knife");
  assert.equal(payload.marketplace, "US");
  assert.equal(payload.deep_collect, true);
});
