# @runkora/omp-plugin

Registers the Kora inference gateway as OMP provider `runkora`. Models come from `GET <KORA_BASE_URL>/models`. The `dialects` field of each model picks the wire API (first match wins, in this order):

| Dialect     | OMP api              |
| ----------- | -------------------- |
| `anthropic` | `anthropic-messages` |
| `responses` | `openai-responses`   |
| `openai`    | `openai-completions` |

A model without a chat capability or without a known dialect (embedding models, for example) is skipped. Select models as `runkora/<id>`.

## Requirements

- omp 18.18.8 or later
- `KORA_API_KEY` in the environment that launches omp

## Install

```sh
git clone git@github.com:runkora/runkora-plugin.git
omp plugin link <path to the clone>
```

`omp plugin link` symlinks the checkout, so edits apply on the next omp start.

## Configuration

| Variable        | Required | Default                           | Purpose                                                   |
| --------------- | -------- | --------------------------------- | --------------------------------------------------------- |
| `KORA_API_KEY`  | yes      | none                              | Bearer token for the gateway                              |
| `KORA_BASE_URL` | no       | `https://api.agents.clearroute.io` | Gateway base URL; the plugin requests `<KORA_BASE_URL>/models` |

## Known workaround

The gateway tags GPT-6 models as `openai` instead of `responses`. The plugin forces every id that contains `gpt-6` to `openai-responses`.

## Fixed defaults

`/models` does not report limits or reasoning support. Every model gets:

- context window: 200000
- max tokens: 32000
- reasoning: off

## Disable or remove

```sh
omp plugin disable @runkora/omp-plugin
omp plugin uninstall @runkora/omp-plugin
```

## Development

```sh
bun install
bun run typecheck
bun test
```
