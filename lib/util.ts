export function summarize(text: string, limit = 1500): string {
  const t = (text ?? "").trim();
  if (t.length <= limit) return t;
  return t.slice(t.length - limit);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
