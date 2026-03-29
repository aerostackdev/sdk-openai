import { describe, it, expect, vi } from 'vitest';
import { executeToolCall, executeToolCalls, formatToolResult } from '../executor.js';
import { WorkspaceClient, AerostackError } from '@aerostack/core';
import type { ChatCompletionMessageToolCall } from 'openai/resources/chat/completions';

function mockClient(callToolResult: unknown, shouldThrow = false): WorkspaceClient {
    return {
        callTool: shouldThrow
            ? vi.fn().mockRejectedValue(callToolResult)
            : vi.fn().mockResolvedValue(callToolResult),
    } as unknown as WorkspaceClient;
}

function makeToolCall(overrides: Partial<ChatCompletionMessageToolCall> = {}): ChatCompletionMessageToolCall {
    return {
        id: 'call_abc123',
        type: 'function',
        function: {
            name: 'github__create_issue',
            arguments: JSON.stringify({ title: 'Bug fix' }),
        },
        ...overrides,
    };
}

describe('executeToolCall', () => {
    it('executes a tool call and returns a tool message', async () => {
        const client = mockClient({
            content: [{ type: 'text', text: 'Issue #42 created' }],
        });

        const result = await executeToolCall(client, makeToolCall());

        expect(result).toEqual({
            role: 'tool',
            tool_call_id: 'call_abc123',
            content: 'Issue #42 created',
        });
        expect(client.callTool).toHaveBeenCalledWith('github__create_issue', { title: 'Bug fix' });
    });

    it('uses nameMap to resolve sanitized names', async () => {
        const client = mockClient({
            content: [{ type: 'text', text: 'done' }],
        });
        const nameMap = new Map([['slack_post_message', 'slack.post.message']]);

        const tc = makeToolCall({
            function: { name: 'slack_post_message', arguments: '{}' },
        });

        await executeToolCall(client, tc, nameMap);

        expect(client.callTool).toHaveBeenCalledWith('slack.post.message', {});
    });

    it('returns error message when AerostackError is thrown', async () => {
        const err = new AerostackError('MCP server down', 503, -32603, 'req-123');
        const client = mockClient(err, true);

        const result = await executeToolCall(client, makeToolCall());

        expect(result.role).toBe('tool');
        expect(result.content).toContain('Error (-32603)');
        expect(result.content).toContain('MCP server down');
    });

    it('returns error message for generic errors', async () => {
        const err = new Error('Network timeout');
        const client = mockClient(err, true);

        const result = await executeToolCall(client, makeToolCall());

        expect(result.content).toBe('Error: Network timeout');
    });

    it('returns error for malformed JSON arguments', async () => {
        const client = mockClient({});
        const tc = makeToolCall({
            function: { name: 'test', arguments: 'not json{' },
        });

        const result = await executeToolCall(client, tc);

        expect(result.content).toContain('Failed to parse tool arguments');
    });

    it('handles empty arguments string', async () => {
        const client = mockClient({
            content: [{ type: 'text', text: 'ok' }],
        });
        const tc = makeToolCall({
            function: { name: 'test', arguments: '' },
        });

        await executeToolCall(client, tc);

        expect(client.callTool).toHaveBeenCalledWith('test', {});
    });
});

describe('executeToolCalls', () => {
    it('executes multiple tool calls in parallel', async () => {
        const client = mockClient({
            content: [{ type: 'text', text: 'done' }],
        });

        const toolCalls = [
            makeToolCall({ id: 'call_1' }),
            makeToolCall({ id: 'call_2' }),
        ];

        const results = await executeToolCalls(client, toolCalls);

        expect(results).toHaveLength(2);
        expect(results[0]!.tool_call_id).toBe('call_1');
        expect(results[1]!.tool_call_id).toBe('call_2');
    });

    it('handles empty array', async () => {
        const client = mockClient({});
        const results = await executeToolCalls(client, []);
        expect(results).toEqual([]);
    });
});

describe('formatToolResult', () => {
    it('formats single text content', () => {
        const result = formatToolResult({
            content: [{ type: 'text', text: 'Hello world' }],
        });
        expect(result).toBe('Hello world');
    });

    it('concatenates multiple text blocks', () => {
        const result = formatToolResult({
            content: [
                { type: 'text', text: 'Line 1' },
                { type: 'text', text: 'Line 2' },
            ],
        });
        expect(result).toBe('Line 1\nLine 2');
    });

    it('handles binary data blocks', () => {
        const result = formatToolResult({
            content: [{ type: 'image', data: 'base64data...', mimeType: 'image/png' }],
        });
        expect(result).toContain('image/png');
        expect(result).toContain('base64');
    });

    it('prefixes error results', () => {
        const result = formatToolResult({
            content: [{ type: 'text', text: 'Something failed' }],
            isError: true,
        });
        expect(result).toBe('Error: Something failed');
    });

    it('handles empty content array', () => {
        expect(formatToolResult({ content: [] })).toBe('Success (no output)');
    });

    it('handles undefined content', () => {
        expect(formatToolResult({})).toBe('Success (no output)');
    });

    it('handles empty content with isError', () => {
        expect(formatToolResult({ content: [], isError: true })).toBe('Error: Tool returned no content');
    });
});
