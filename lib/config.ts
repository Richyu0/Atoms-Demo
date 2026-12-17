export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  parseModel: string;
  codeModel: string;
  mock: boolean;
}

let cached: LlmConfig | null = null;

export function loadConfig(): LlmConfig {
  if (cached) return cached;
  const mock = process.env.MOCK_LLM === "1";
  const model = (process.env.MODEL ?? "").trim();
  cached = {
    mock,
    baseUrl: (process.env.BASE_URL ?? "").trim(),
    apiKey: (process.env.API_KEY ?? "").trim(),
    model,
    parseModel: (process.env.MODEL_PARSE ?? model).trim(),
    codeModel: (process.env.MODEL_CODE ?? model).trim(),
  };
  return cached;
}

export function assertConfig(): void {
  const c = loadConfig();
  if (c.mock) return;
  const missing = (
    [
      ["BASE_URL", c.baseUrl],
      ["API_KEY", c.apiKey],
      ["MODEL", c.model],
    ] as const
  )
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) {
    throw new Error(
      `LLM 配置缺失：${missing.join("、")}。请设置环境变量，或设置 MOCK_LLM=1 使用模拟模式。`,
    );
  }
}

export function resetConfigCache(): void {
  cached = null;
}
