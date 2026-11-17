import { afterEach, describe, expect, mock, test } from "bun:test";

import { fetchKoraModels, pickApi, toProviderModels } from "../src/runkora-provider.ts";

describe("pickApi", () => {
  test("prefers anthropic over openai", () => {
    expect(pickApi(["openai", "anthropic"])).toBe("anthropic-messages");
  });

  test("prefers responses over openai", () => {
    expect(pickApi(["openai", "responses"])).toBe("openai-responses");
  });

  test("maps openai alone to openai-completions", () => {
    expect(pickApi(["openai"])).toBe("openai-completions");
  });

  test("returns undefined for unknown dialects", () => {
    expect(pickApi(["embedding"])).toBeUndefined();
  });

  test("returns undefined for missing dialects", () => {
    expect(pickApi(undefined)).toBeUndefined();
  });
});

describe("toProviderModels", () => {
  test("throws when the payload has no data array", () => {
    expect(() => toProviderModels({})).toThrow("Kora /v1/models: response has no data array");
    expect(() => toProviderModels(null)).toThrow("Kora /v1/models: response has no data array");
  });

  test("skips invalid entries and keeps entries without capabilities", () => {
    const models = toProviderModels({
      data: [
        { id: 42, dialects: ["openai"] },
        { id: "no-chat", capabilities: ["embedding"], dialects: ["openai"] },
        { id: "no-dialect", capabilities: ["chat"], dialects: ["embedding"] },
        { id: "no-capabilities", dialects: ["openai"] },
      ],
    });

    expect(models.map(model => model.id)).toEqual(["no-capabilities"]);
  });

  test("forces gpt-6 models to openai-responses", () => {
    const [model] = toProviderModels({ data: [{ id: "vendor/gpt-6-turbo", dialects: ["openai"] }] });

    expect(model?.api).toBe("openai-responses");
  });

  test("maps fields and applies fixed defaults", () => {
    const models = toProviderModels({
      data: [
        {
          id: "full",
          display_name: "Full Model",
          dialects: ["anthropic"],
          input_modalities: ["text", "image"],
          pricing: {
            effective_input_cost_per_1m: 1.5,
            effective_output_cost_per_1m: 7.5,
            cache_read_cost_per_1m: 0.15,
            cache_write_cost_per_1m: 1.875,
          },
        },
        {
          id: "bare",
          dialects: ["openai"],
          pricing: { effective_input_cost_per_1m: null, effective_output_cost_per_1m: null },
        },
        { id: "nopricing", dialects: ["openai"] },
      ],
    });

    expect(models[0]).toEqual({
      id: "full",
      name: "Full Model",
      api: "anthropic-messages",
      reasoning: false,
      input: ["text", "image"],
      cost: { input: 1.5, output: 7.5, cacheRead: 0.15, cacheWrite: 1.875 },
      contextWindow: 200000,
      maxTokens: 32000,
    });
    expect(models[1]).toEqual({
      id: "bare",
      name: "bare",
      api: "openai-completions",
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 200000,
      maxTokens: 32000,
    });
    expect(models[2]?.cost).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });
});

describe("fetchKoraModels", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("rejects without calling fetch when the api key is missing", async () => {
    const fetchMock = mock(async () => new Response("{}"));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(fetchKoraModels("https://gw.example/v1", undefined)).rejects.toThrow("KORA_API_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("requests <base>/models with a bearer token", async () => {
    const fetchMock = mock(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ id: "m1", dialects: ["openai"] }] }), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const models = await fetchKoraModels("https://gw.example/v1//", "k");

    expect(models.map(model => model.id)).toEqual(["m1"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://gw.example/v1/models");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });

  test("rejects on a non-OK response", async () => {
    globalThis.fetch = mock(async () => new Response("denied", { status: 401 })) as unknown as typeof fetch;

    await expect(fetchKoraModels("https://gw.example/v1", "k")).rejects.toThrow("Kora /v1/models returned HTTP 401");
  });
});
