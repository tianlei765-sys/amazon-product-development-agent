import test from "node:test";
import assert from "node:assert/strict";

import { dashboardUrlForTask, listingUrlForTask, reportUrlForTask } from "./task-links.ts";

test("reportUrlForTask includes the selected task id", () => {
  assert.equal(reportUrlForTask("task_abc123"), "/report?taskId=task_abc123");
});

test("listingUrlForTask includes the selected task id", () => {
  assert.equal(listingUrlForTask("task_abc123"), "/listing?taskId=task_abc123");
});

test("dashboardUrlForTask includes the selected task id", () => {
  assert.equal(dashboardUrlForTask("task_abc123"), "/dashboard?taskId=task_abc123");
});
