/**
 * Executes OpenAI tool calls by proxying them through WorkspaceClient.
 */
import type { ChatCompletionMessageToolCall } from 'openai/resources/chat/completions';
import type { ChatCompletionToolMessageParam } from 'openai/resources/chat/completions';
import { WorkspaceClient, AerostackError } from '@aerostack/core';
import type { McpToolResult } from '@aerostack/core';

export interface WorkspaceConfig {
    /** Workspace slug */
    workspace: string;
    /** Workspace token (mwt_...) */
    token: string;
    /** Override gateway base URL */
    baseUrl?: string;
}

/**
 * Execute a single OpenAI tool call against the Aerostack workspace.
 *
 * Returns a ChatCompletionToolMessageParam ready to append to messages.
 * Errors from the workspace are returned as tool error messages (not thrown),
 * because OpenAI expects a tool message back even when tools fail.
 *
 * @param nameMap - Optional reverse map from sanitized→original tool names
 */
export async function executeToolCall(
    client: WorkspaceClient,
    toolCall: ChatCompletionMessageToolCall,
    nameMap?: Map<string, string>,
): Promise<ChatCompletionToolMessageParam> {
    const originalName = nameMap?.get(toolCall.function.name) ?? toolCall.function.name;

    let args: Record<string, unknown>;
    try {
        args = JSON.parse(toolCall.function.arguments || '{}') as Record<string, unknown>;
    } catch {
        return {
            role: 'tool',
            tool_call_id: toolCall.id,
            content: `Error: Failed to parse tool arguments as JSON`,
        };
    }

    try {
        const result = await client.callTool(originalName, args);
        return {
            role: 'tool',
            tool_call_id: toolCall.id,
            content: formatToolResult(result),
        };
    } catch (err) {
        const message = err instanceof AerostackError
            ? `Error (${err.rpcCode}): ${err.message}`
            : err instanceof Error
                ? `Error: ${err.message}`
                : 'Error: Unknown error executing tool';

        return {
            role: 'tool',
            tool_call_id: toolCall.id,
            content: message,
        };
    }
}

/**
 * Execute multiple tool calls in parallel.
 *
 * Returns an array of ChatCompletionToolMessageParam in the same order as input.
 */
export async function executeToolCalls(
    client: WorkspaceClient,
    toolCalls: ChatCompletionMessageToolCall[],
    nameMap?: Map<string, string>,
): Promise<ChatCompletionToolMessageParam[]> {
    return Promise.all(
        toolCalls.map(tc => executeToolCall(client, tc, nameMap)),
    );
}

/**
 * Flatten McpToolResult content array into a single string for OpenAI.
 *
 * McpToolResult.content is an array of content blocks (text, base64 data, etc.).
 * OpenAI tool messages expect a single string. We concatenate text blocks and
 * JSON-serialize any non-text content.
 */
export function formatToolResult(result: McpToolResult): string {
    if (!result.content || result.content.length === 0) {
        return result.isError ? 'Error: Tool returned no content' : 'Success (no output)';
    }

    const parts: string[] = [];
    for (const block of result.content) {
        if (block.text) {
            parts.push(block.text);
        } else if (block.data) {
            parts.push(`[${block.mimeType ?? 'binary'} data: ${block.data.length} chars base64]`);
        } else {
            parts.push(JSON.stringify(block));
        }
    }

    const text = parts.join('\n');
    return result.isError ? `Error: ${text}` : text;
}
