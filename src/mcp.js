// MCP-Server anbinden – gleiches Format wie Claude Desktop (FreeChat-Daten/mcp.json):
// { "mcpServers": { "name": { "command": "npx", "args": ["-y", "paket"], "env": { } } } }
const fs = require('fs');
const path = require('path');

const EXAMPLE = {
  mcpServers: {
    '_beispiel_deaktiviert': {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users\\Max Mustermann\\Documents'],
      disabled: true
    }
  }
};

class McpManager {
  constructor(store) {
    this.store = store;
    this.file = path.join(store.dir, 'mcp.json');
    this.servers = new Map(); // name -> { client, transport, tools, status, error }
    if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, JSON.stringify(EXAMPLE, null, 2), 'utf8');
  }

  readConfig() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { return { mcpServers: {}, _fehler: 'mcp.json ist kein gültiges JSON: ' + e.message }; }
  }
  saveConfig(text) {
    JSON.parse(text); // wirft bei Fehler
    fs.writeFileSync(this.file, text, 'utf8');
  }

  async connectAll() {
    await this.closeAll();
    const cfg = this.readConfig();
    const entries = Object.entries(cfg.mcpServers || {}).filter(([, c]) => c && !c.disabled);
    await Promise.all(entries.map(([name, c]) => this.connect(name, c)));
    return this.status();
  }

  async connect(name, c) {
    const entry = { name, tools: [], status: 'verbinde', error: null };
    this.servers.set(name, entry);
    try {
      const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
      const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
      const transport = new StdioClientTransport({ command: c.command, args: c.args || [], env: { ...process.env, ...(c.env || {}) }, cwd: c.cwd, stderr: 'pipe' });
      const client = new Client({ name: 'FreeChat', version: '0.2.0' }, { capabilities: {} });
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung beim Start (60 s)')), 60000));
      await Promise.race([client.connect(transport), timeout]);
      const list = await client.listTools();
      Object.assign(entry, { client, transport, tools: list.tools || [], status: 'verbunden' });
    } catch (e) {
      Object.assign(entry, { status: 'fehler', error: e.message });
    }
  }

  async closeAll() {
    for (const s of this.servers.values()) { try { await s.client && s.client.close(); } catch {} }
    this.servers.clear();
  }

  status() {
    return [...this.servers.values()].map(s => ({ name: s.name, status: s.status, error: s.error, tools: s.tools.map(t => t.name) }));
  }

  // Werkzeuge im OpenAI-Format; Name: mcp_<server>_<werkzeug> (max. 64 Zeichen)
  toolDefs() {
    const out = [];
    this.map = {};
    for (const s of this.servers.values()) {
      if (s.status !== 'verbunden') continue;
      for (const t of s.tools) {
        let n = `mcp_${s.name}_${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
        while (this.map[n]) n = n.slice(0, 60) + '_' + Object.keys(this.map).length;
        this.map[n] = { server: s.name, tool: t.name };
        out.push({ type: 'function', function: { name: n, description: `[MCP ${s.name}] ${t.description || t.name}`.slice(0, 1000), parameters: t.inputSchema && t.inputSchema.type ? t.inputSchema : { type: 'object', properties: {} } } });
      }
    }
    return out;
  }

  resolve(name) { return this.map && this.map[name]; }

  async call(name, args) {
    const r = this.resolve(name);
    if (!r) return { ok: false, fehler: 'Unbekanntes MCP-Werkzeug' };
    const s = this.servers.get(r.server);
    if (!s || !s.client) return { ok: false, fehler: `MCP-Server ${r.server} ist nicht verbunden` };
    try {
      const res = await s.client.callTool({ name: r.tool, arguments: args || {} });
      const text = (res.content || []).map(c => c.type === 'text' ? c.text : `[${c.type}]`).join('\n');
      return { ok: !res.isError, ergebnis: text.length > 15000 ? text.slice(0, 15000) + '\n…(gekürzt)' : text };
    } catch (e) { return { ok: false, fehler: e.message }; }
  }
}

module.exports = { McpManager };
