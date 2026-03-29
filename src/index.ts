/**
 * @aerostack/sdk-openai — Use Aerostack workspace tools as OpenAI function-calling tools.
 *
 * @example Standalone functions
 * ```ts
 * import { getTools, handleToolCall, handleToolCalls } from '@aerostack/sdk-openai';
 * import OpenAI from 'openai';
 *
 * const openai = new OpenAI();
 * const config = { workspace: 'my-workspace', token: 'mwt_...' };
 *
 * const tools = await getTools(config);
 * const response = await openai.chat.completions.create({
 *     model: 'gpt-4o',
 *     messages: [{ role: 'user', content: 'Create a GitHub issue for the login bug' }],
 *     tools,
 * });
 *
 * const toolCalls = response.choices[0]?.message.tool_calls;
 * if (toolCalls) {
 *     const results = await handleToolCalls(toolCalls, config);
 *     // results are ChatCompletionToolMessageParam[] — append to messages and continue
 * }
 * ```
 *
 * @example Factory pattern
 * ```ts
 * const client = createAerostackOpenAI({ workspace: 'my-workspace', token: 'mwt_...' });
 * const tools = await client.tools();
 * const results = await client.handleToolCalls(toolCalls);
 * ```
 */

import type { ChatCompletionTool, ChatCompletionMessageToolCall, ChatCompletionToolMessageParam } from 'openai/resources/chat/completions';
import { WorkspaceClient } from '@aerostack/core';
import type { McpTool } from '@aerostack/core';
import { convertTools, buildNameMap } from './converter.js';
import { executeToolCall, executeToolCalls } from './executor.js';
import type { WorkspaceConfig } from './executor.js';

// Re-export types consumers might need
export type { WorkspaceConfig } from './executor.js';
export { convertTools, convertTool, sanitizeToolName, isValidOpenAIName } from './converter.js';
export { formatToolResult } from './executor.js';

/** Result from getTools — includes both the OpenAI tools and the name map for execution. */
export interface ToolSet {
    /** OpenAI-formatted tools, ready for chat.completions.create({ tools }) */
    tools: ChatCompletionTool[];
    /** Reverse map from sanitized names to original MCP tool names (used internally by handleToolCall) */
    nameMap: Map<string, string>;
    /** Raw MCP tools from the workspace */
    raw: McpTool[];
}

function createWorkspaceClient(config: WorkspaceConfig): WorkspaceClient {
    return new WorkspaceClient({
        slug: config.workspace,
        token: config.token,
        baseUrl: config.baseUrl,
    });
}

// ---------------------------------------------------------------------------
// Standalone functions
// ---------------------------------------------------------------------------

/**
 * Fetch tools from an Aerostack workspace and convert to OpenAI format.
 *
 * Returns a ToolSet containing the formatted tools, a name map for execution,
 * and the raw MCP tools for inspection.
 */
export async function getTools(config: WorkspaceConfig): Promise<ToolSet> {
    const client = createWorkspaceClient(config);
    const raw = await client.listTools();
    const tools = convertTools(raw);
    const nameMap = buildNameMap(raw);
    return { tools, nameMap, raw };
}

/**
 * Execute a single OpenAI tool call against the workspace.
 *
 * @param toolCall - A tool call from response.choices[0].message.tool_calls
 * @param config - Workspace connection config
 * @param nameMap - Optional name map from getTools() (pass if tools were renamed)
 */
export async function handleToolCall(
    toolCall: ChatCompletionMessageToolCall,
    config: WorkspaceConfig,
    nameMap?: Map<string, string>,
): Promise<ChatCompletionToolMessageParam> {
    const client = createWorkspaceClient(config);
    return executeToolCall(client, toolCall, nameMap);
}

/**
 * Execute multiple OpenAI tool calls in parallel against the workspace.
 *
 * Returns ChatCompletionToolMessageParam[] in the same order as input —
 * ready to append to your messages array.
 */
export async function handleToolCalls(
    toolCalls: ChatCompletionMessageToolCall[],
    config: WorkspaceConfig,
    nameMap?: Map<string, string>,
): Promise<ChatCompletionToolMessageParam[]> {
    const client = createWorkspaceClient(config);
    return executeToolCalls(client, toolCalls, nameMap);
}

// ---------------------------------------------------------------------------
// Factory pattern
// ---------------------------------------------------------------------------

export interface AerostackOpenAIClient {
    /** Fetch and convert workspace tools to OpenAI format. */
    tools(): Promise<ToolSet>;
    /** Execute a single tool call. */
    handleToolCall(toolCall: ChatCompletionMessageToolCall): Promise<ChatCompletionToolMessageParam>;
    /** Execute multiple tool calls in parallel. */
    handleToolCalls(toolCalls: ChatCompletionMessageToolCall[]): Promise<ChatCompletionToolMessageParam[]>;
    /** Access the underlying WorkspaceClient for advanced use. */
    readonly workspaceClient: WorkspaceClient;
}

/**
 * Create a reusable Aerostack OpenAI client.
 *
 * Reuses a single WorkspaceClient instance and caches the name map
 * after the first tools() call for consistent tool name resolution.
 */
export function createAerostackOpenAI(config: WorkspaceConfig): AerostackOpenAIClient {
    const wsClient = createWorkspaceClient(config);
    let cachedNameMap: Map<string, string> | undefined;

    /** Ensure name map is populated — fetches tools on first call. */
    async function ensureNameMap(): Promise<Map<string, string>> {
        if (!cachedNameMap) {
            const raw = await wsClient.listTools();
            cachedNameMap = buildNameMap(raw);
        }
        return cachedNameMap;
    }

    return {
        async tools(): Promise<ToolSet> {
            const raw = await wsClient.listTools();
            const tools = convertTools(raw);
            const nameMap = buildNameMap(raw);
            cachedNameMap = nameMap;
            return { tools, nameMap, raw };
        },

        async handleToolCall(toolCall: ChatCompletionMessageToolCall): Promise<ChatCompletionToolMessageParam> {
            const nameMap = await ensureNameMap();
            return executeToolCall(wsClient, toolCall, nameMap);
        },

        async handleToolCalls(toolCalls: ChatCompletionMessageToolCall[]): Promise<ChatCompletionToolMessageParam[]> {
            const nameMap = await ensureNameMap();
            return executeToolCalls(wsClient, toolCalls, nameMap);
        },

        get workspaceClient(): WorkspaceClient {
            return wsClient;
        },
    };
}
