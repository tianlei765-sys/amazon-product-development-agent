function withTaskId(path: string, taskId?: string | null) {
  return taskId ? `${path}?taskId=${encodeURIComponent(taskId)}` : path;
}

export function reportUrlForTask(taskId?: string | null) {
  return withTaskId("/report", taskId);
}

export function listingUrlForTask(taskId?: string | null) {
  return withTaskId("/listing", taskId);
}

export function dashboardUrlForTask(taskId?: string | null) {
  return withTaskId("/dashboard", taskId);
}
