/**
 * Converts Aerostack McpTool definitions to OpenAI ChatCompletionTool format.
 */
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import type { McpTool } from '@aerostack/core';

/** OpenAI function names must match: ^[a-zA-Z0-9_-]{1,64}$ */
const OPENAI_FUNCTION_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Convert an array of McpTool definitions to OpenAI ChatCompletionTool format.
 *
 * Handles edge cases:
 * - Undefined inputSchema → empty object schema
 * - Tool names exceeding 64 chars → truncated with hash suffix
 * - Invalid characters in tool names → sanitized
 */
export function convertTools(mcpTools: McpTool[]): ChatCompletionTool[] {
    return mcpTools.map(convertTool);
}

/**
 * Convert a single McpTool to OpenAI ChatCompletionTool format.
 */
export function convertTool(tool: McpTool): ChatCompletionTool {
    const name = sanitizeToolName(tool.name);
    const parameters = tool.inputSchema
        ? (tool.inputSchema as Record<string, unknown>)
        : { type: 'object' as const, properties: {} };

    return {
        type: 'function',
        function: {
            name,
            ...(tool.description ? { description: tool.description } : {}),
            parameters,
        },
    };
}

/**
 * Sanitize a tool name to comply with OpenAI's function name constraints.
 * - Replace invalid characters with underscores
 * - Truncate to 64 characters (keeping a short hash suffix for uniqueness)
 */
export function sanitizeToolName(name: string): string {
    if (!name) {
        throw new Error('Tool name cannot be empty');
    }

    // Replace any character not in [a-zA-Z0-9_-] with underscore
    let sanitized = name.replace(/[^a-zA-Z0-9_-]/g, '_');

    // Truncate if over 64 chars — use last 8 chars as hash-like suffix
    if (sanitized.length > 64) {
        const hash = simpleHash(name);
        sanitized = sanitized.slice(0, 55) + '_' + hash;
    }

    return sanitized;
}

/** Simple string hash producing an 8-char hex string. */
function simpleHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash + char) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0').slice(0, 8);
}

/**
 * Build a reverse mapping from sanitized OpenAI tool names back to original MCP tool names.
 * Needed when tool names are truncated/sanitized.
 *
 * Throws if two distinct MCP tool names sanitize to the same OpenAI name,
 * since that would cause silent wrong-dispatch.
 */
export function buildNameMap(mcpTools: McpTool[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const tool of mcpTools) {
        const sanitized = sanitizeToolName(tool.name);
        const existing = map.get(sanitized);
        if (existing && existing !== tool.name) {
            throw new Error(
                `Tool name collision: "${tool.name}" and "${existing}" both sanitize to "${sanitized}". ` +
                `Rename one of the tools in your workspace to avoid ambiguity.`,
            );
        }
        map.set(sanitized, tool.name);
    }
    return map;
}

/** Check if a tool name is valid for OpenAI without modification. */
export function isValidOpenAIName(name: string): boolean {
    return OPENAI_FUNCTION_NAME_RE.test(name);
}
