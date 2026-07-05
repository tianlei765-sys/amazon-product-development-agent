export type LocalTaskHistoryItem = {
  task_id: string;
  query: string;
  marketplace: string;
  created_at: string;
  status: string;
  score?: number | null;
  grade?: string | null;
  export_status?: string;
};

const HISTORY_KEY = "apda:task-history";

export function readLocalTaskHistory(): LocalTaskHistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as LocalTaskHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalTaskHistory(items: LocalTaskHistoryItem[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 80)));
}

export function rememberTask(item: LocalTaskHistoryItem) {
  const existing = readLocalTaskHistory();
  const previous = existing.find((row) => row.task_id === item.task_id);
  const merged = {
    ...previous,
    ...item,
    created_at: previous?.created_at || item.created_at
  };
  const next = [merged, ...existing.filter((row) => row.task_id !== item.task_id)];
  saveLocalTaskHistory(next);
}

export function mergeTaskHistory(serverItems: LocalTaskHistoryItem[], localItems = readLocalTaskHistory()) {
  const byId = new Map<string, LocalTaskHistoryItem>();
  for (const item of localItems) byId.set(item.task_id, item);
  for (const item of serverItems) {
    byId.set(item.task_id, { ...byId.get(item.task_id), ...item });
  }
  return Array.from(byId.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
