let apiKey: string | null = null;

export function clearLegacyApiKey(): void {
  try {
    window.localStorage.removeItem("codenames-ai-key");
  } catch {
    // The browser may block access to persistent storage.
  }
}

export function getApiKey(): string | null {
  return apiKey;
}

export function setApiKey(value: string | null): void {
  apiKey = value;
}
