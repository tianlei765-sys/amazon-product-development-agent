export type AgentUiSettings = {
  marketplace: string;
  maxResults: string;
  collectionMode: "fast" | "deep";
  autoOpenReport: string;
};

export const SETTINGS_KEY = "apda:settings";

export function readAgentSettings(): AgentUiSettings {
  if (typeof window === "undefined") {
    return { marketplace: "US", maxResults: "10", collectionMode: "fast", autoOpenReport: "yes" };
  }
  try {
    const saved = window.localStorage.getItem(SETTINGS_KEY);
    return {
      marketplace: "US",
      maxResults: "10",
      collectionMode: "fast",
      autoOpenReport: "yes",
      ...(saved ? JSON.parse(saved) : {})
    };
  } catch {
    return { marketplace: "US", maxResults: "10", collectionMode: "fast", autoOpenReport: "yes" };
  }
}
