import { describe, it, expect } from 'vitest';
import { convertTool, convertTools, sanitizeToolName, buildNameMap, isValidOpenAIName } from '../converter.js';
import type { McpTool } from '@aerostack/core';

describe('convertTool', () => {
    it('converts a standard MCP tool to OpenAI format', () => {
        const mcpTool: McpTool = {
            name: 'github__create_issue',
            description: 'Create a GitHub issue',
            inputSchema: {
                type: 'object',
                properties: {
                    title: { type: 'string' },
                    body: { type: 'string' },
                },
                required: ['title'],
            },
        };

        const result = convertTool(mcpTool);

        expect(result).toEqual({
            type: 'function',
            function: {
                name: 'github__create_issue',
                description: 'Create a GitHub issue',
                parameters: {
                    type: 'object',
                    properties: {
                        title: { type: 'string' },
                        body: { type: 'string' },
                    },
                    required: ['title'],
                },
            },
        });
    });

    it('handles undefined inputSchema with empty object schema', () => {
        const mcpTool: McpTool = {
            name: 'slack__ping',
            description: 'Ping Slack',
        };

        const result = convertTool(mcpTool);

        expect(result.function.parameters).toEqual({
            type: 'object',
            properties: {},
        });
    });

    it('handles undefined description', () => {
        const mcpTool: McpTool = {
            name: 'my_tool',
            inputSchema: { type: 'object', properties: {} },
        };

        const result = convertTool(mcpTool);

        expect(result.function.description).toBeUndefined();
        expect(result.function.name).toBe('my_tool');
    });

    it('handles tool with empty description', () => {
        const mcpTool: McpTool = {
            name: 'my_tool',
            description: '',
            inputSchema: { type: 'object', properties: {} },
        };

        const result = convertTool(mcpTool);

        // Empty string is falsy, so description should be omitted
        expect(result.function).not.toHaveProperty('description');
    });
});

describe('convertTools', () => {
    it('converts an array of tools', () => {
        const tools: McpTool[] = [
            { name: 'tool_a', description: 'A' },
            { name: 'tool_b', description: 'B' },
        ];

        const result = convertTools(tools);

        expect(result).toHaveLength(2);
        expect(result[0]!.function.name).toBe('tool_a');
        expect(result[1]!.function.name).toBe('tool_b');
    });

    it('handles empty array', () => {
        expect(convertTools([])).toEqual([]);
    });
});

describe('sanitizeToolName', () => {
    it('passes through valid names unchanged', () => {
        expect(sanitizeToolName('github__create_issue')).toBe('github__create_issue');
        expect(sanitizeToolName('my-tool-123')).toBe('my-tool-123');
    });

    it('replaces invalid characters with underscores', () => {
        expect(sanitizeToolName('my.tool.name')).toBe('my_tool_name');
        expect(sanitizeToolName('tool with spaces')).toBe('tool_with_spaces');
    });

    it('throws on empty name', () => {
        expect(() => sanitizeToolName('')).toThrow(/empty/i);
    });

    it('truncates names over 64 characters', () => {
        const longName = 'a'.repeat(100);
        const result = sanitizeToolName(longName);
        expect(result.length).toBeLessThanOrEqual(64);
    });

    it('produces different truncated names for different long inputs', () => {
        const name1 = 'server_one__' + 'a'.repeat(100);
        const name2 = 'server_two__' + 'b'.repeat(100);
        const result1 = sanitizeToolName(name1);
        const result2 = sanitizeToolName(name2);
        expect(result1).not.toBe(result2);
    });
});

describe('buildNameMap', () => {
    it('maps sanitized names back to originals', () => {
        const tools: McpTool[] = [
            { name: 'github__create_issue' },
            { name: 'slack.post.message' },
        ];

        const map = buildNameMap(tools);

        expect(map.get('github__create_issue')).toBe('github__create_issue');
        expect(map.get('slack_post_message')).toBe('slack.post.message');
    });

    it('throws on name collision', () => {
        const tools: McpTool[] = [
            { name: 'server.create' },
            { name: 'server_create' },
        ];

        expect(() => buildNameMap(tools)).toThrow(/collision/i);
    });

    it('allows duplicate identical names', () => {
        const tools: McpTool[] = [
            { name: 'my_tool' },
            { name: 'my_tool' },
        ];

        expect(() => buildNameMap(tools)).not.toThrow();
    });
});

describe('isValidOpenAIName', () => {
    it('accepts valid names', () => {
        expect(isValidOpenAIName('my_tool')).toBe(true);
        expect(isValidOpenAIName('github__create_issue')).toBe(true);
        expect(isValidOpenAIName('a-b-c')).toBe(true);
    });

    it('rejects names with invalid characters', () => {
        expect(isValidOpenAIName('my.tool')).toBe(false);
        expect(isValidOpenAIName('tool name')).toBe(false);
    });

    it('rejects names over 64 characters', () => {
        expect(isValidOpenAIName('a'.repeat(65))).toBe(false);
    });

    it('rejects empty string', () => {
        expect(isValidOpenAIName('')).toBe(false);
    });
});
