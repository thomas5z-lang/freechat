// Mini-MCP-Server nur für den Test: ein Werkzeug "echo"
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const server = new McpServer({ name: 'echo', version: '1.0.0' });
server.tool('echo', 'Gibt den Text zurück', { text: z.string() }, async ({ text }) => ({ content: [{ type: 'text', text: 'Echo: ' + text }] }));
server.connect(new StdioServerTransport());
