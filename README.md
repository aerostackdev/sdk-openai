# @aerostack/sdk-openai

Use [Aerostack](https://aerostack.dev) workspace tools as OpenAI function-calling tools.

## Install

```bash
npm install @aerostack/sdk-openai openai
```

## Quick Start

```typescript
import OpenAI from 'openai';
import { getTools, handleToolCalls } from '@aerostack/sdk-openai';

const openai = new OpenAI();
const config = { workspace: 'my-workspace', token: 'mwt_...' };

// 1. Fetch workspace tools in OpenAI format
const { tools } = await getTools(config);

// 2. Use them in a chat completion
const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'Create a GitHub issue for the login bug' }],
    tools,
});

// 3. Execute tool calls
const toolCalls = response.choices[0]?.message.tool_calls;
if (toolCalls) {
    const results = await handleToolCalls(toolCalls, config);
    // results are ChatCompletionToolMessageParam[] — append to messages and continue
}
```

## Factory Pattern

For reusable clients that cache tool name mappings:

```typescript
import { createAerostackOpenAI } from '@aerostack/sdk-openai';

const aero = createAerostackOpenAI({ workspace: 'my-workspace', token: 'mwt_...' });

const { tools } = await aero.tools();
// ... after getting tool_calls from OpenAI ...
const results = await aero.handleToolCalls(toolCalls);
```

## API

### `getTools(config)` → `Promise<ToolSet>`

Fetches tools from the workspace and converts to OpenAI format. Returns `{ tools, nameMap, raw }`.

### `handleToolCall(toolCall, config, nameMap?)` → `Promise<ChatCompletionToolMessageParam>`

Executes a single tool call. Errors are returned as tool messages (not thrown).

### `handleToolCalls(toolCalls, config, nameMap?)` → `Promise<ChatCompletionToolMessageParam[]>`

Executes multiple tool calls in parallel.

### `createAerostackOpenAI(config)` → `AerostackOpenAIClient`

Creates a reusable client with cached name mappings.

## Requirements

- `openai` >= 4.20.0
- An Aerostack workspace with a token (`mwt_...`)
