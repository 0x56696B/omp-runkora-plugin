/**
 * runkora-provider.ts
 *
 * Registers the Kora inference gateway as OMP provider `runkora` and picks the
 * wire API for each model from the `dialects` field of `GET <base URL>/models`.
 *
 * Dialect -> OMP api (first match wins, in this order):
 *   anthropic  -> anthropic-messages
 *   responses  -> openai-responses
 *   openai     -> openai-completions
 * A model without a chat capability or without a known dialect (embedding
 * models, for example) is skipped.
 *
 * Config (environment):
 *   KORA_API_KEY   bearer token for the gateway (required)
 *   KORA_BASE_URL  gateway base URL; the plugin requests `<KORA_BASE_URL>/models`
 *                  (default https://api.agents.clearroute.io)
 *
 * `/models` does not report context window, output limit, or reasoning
 * support. The fixed defaults below apply to every model.
 */

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

const PROVIDER = "runkora";
const DEFAULT_BASE_URL = "https://api.agents.clearroute.io";
const API_KEY_ENV = "KORA_API_KEY";
const FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_CONTEXT_WINDOW = 200_000;
const DEFAULT_MAX_TOKENS = 32_000;

type KoraApi = "anthropic-messages" | "openai-completions" | "openai-responses";

interface KoraModel {
  id: string;
  display_name?: string;
  dialects?: string[];
  capabilities?: string[];
  input_modalities?: string[];
  pricing?: {
    effective_input_cost_per_1m?: number | null;
    effective_output_cost_per_1m?: number | null;
    cache_read_cost_per_1m?: number;
    cache_write_cost_per_1m?: number;
  };
}

interface ProviderModel {
  id: string;
  name: string;
  api: KoraApi;
  reasoning: boolean;
  input: ("text" | "image")[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
}

export function pickApi(dialects: readonly string[] | undefined): KoraApi | undefined {
  if (!dialects)
    return undefined;

  if (dialects.includes("anthropic"))
    return "anthropic-messages";

  if (dialects.includes("responses"))
    return "openai-responses";

  if (dialects.includes("openai"))
    return "openai-completions";

  return undefined;
}

export function toProviderModels(payload: unknown): ProviderModel[] {
  const data = (payload as { data?: unknown } | null)?.data;

  if (!Array.isArray(data)) 
    throw new Error("Kora /v1/models: response has no data array");

  const models: ProviderModel[] = [];

  for (const entry of data as KoraModel[]) {
    if (typeof entry?.id !== "string") 
      continue;

    if (entry.capabilities && !entry.capabilities.includes("chat")) 
      continue;

    let api = pickApi(entry.dialects);

    if (!api)
      continue;

    //TEMP FIX: GPT-6 models are tagged with `openai`, rather than `responses`
    if (entry.id.includes("gpt-6"))
      api = "openai-responses";

    const pricing = entry.pricing;

    models.push({
      id: entry.id,
      name: entry.display_name || entry.id,
      api,
      reasoning: false,
      input: entry.input_modalities?.includes("image") ? ["text", "image"] : ["text"],
      cost: {
        input: pricing?.effective_input_cost_per_1m ?? 0,
        output: pricing?.effective_output_cost_per_1m ?? 0,
        cacheRead: pricing?.cache_read_cost_per_1m ?? 0,
        cacheWrite: pricing?.cache_write_cost_per_1m ?? 0,
      },
      contextWindow: DEFAULT_CONTEXT_WINDOW,
      maxTokens: DEFAULT_MAX_TOKENS,
    });
  }

  return models;
}

export async function fetchKoraModels(baseUrl: string, apiKey: string | undefined): Promise<ProviderModel[]> {
  if (!apiKey)
    throw new Error(`${API_KEY_ENV} is not set`);

  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok)
    throw new Error(`Kora /v1/models returned HTTP ${response.status}`);

  return toProviderModels(await response.json());
}


export default function koraProvider(pi: ExtensionAPI) {
  pi.setLabel("Kora provider");
  const baseUrl = process.env.KORA_BASE_URL || DEFAULT_BASE_URL;

  pi.registerProvider(PROVIDER, {
    baseUrl,
    apiKey: API_KEY_ENV,
    authHeader: true,
    fetchDynamicModels: apiKey => fetchKoraModels(baseUrl, apiKey),
  });
}
