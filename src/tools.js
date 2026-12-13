// Werkzeuge, die das Modell aufrufen darf. Alles bleibt im eigenen Ordner "FreeChat-Daten/Dateien".
const fs = require('fs');
const path = require('path');
const docx = require('docx');
const ExcelJS = require('exceljs');
const { webSearch, readPage } = require('./web');
const pc = require('./pc');
const { buildSchematic } = require('./schematic');
const { letterHtml, letterDocx, markdownPage } = require('./letter');
const { Extras, extraToolDefs, EXCEL_DIAGRAMM_PARAM, addChart } = require('./extras');
const { SCREEN_TOOLS } = require('./screen');
const { Agent, AGENT_TOOLS, DEV_TOOLS, isActive: agentActive, isTurbo, commandEnv } = require('./agent');

const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'datei_erstellen',
      description: 'Erstellt eine Textdatei im eigenen Dateien-Ordner: Programme/Skripte (.py, .js, .bat, .ps1 …), HTML-Seiten und kleine Web-Tools (.html, alles in einer Datei mit CSS/JS), Markdown, CSV, JSON, Konfigurationen. Für Programme den vollständigen, lauffähigen Code schreiben.',
      parameters: {
        type: 'object',
        properties: {
          dateiname: { type: 'string', description: 'Dateiname mit Endung, optional mit Unterordner, z. B. "rechner/rechner.py"' },
          inhalt: { type: 'string', description: 'Vollständiger Inhalt der Datei' }
        },
        required: ['dateiname', 'inhalt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'word_erstellen',
      description: 'Erstellt ein Word-Dokument (.docx). Inhalt als einfaches Markdown: "# " Überschrift 1, "## " Überschrift 2, "### " Überschrift 3, "- " Aufzählung, "1. " Nummerierung, **fett**, *kursiv*, Tabellen mit | Spalte | Spalte |, Leerzeile = neuer Absatz.',
      parameters: {
        type: 'object',
        properties: {
          dateiname: { type: 'string', description: 'z. B. "Bewerbung.docx"' },
          inhalt: { type: 'string', description: 'Dokumentinhalt im einfachen Markdown' }
        },
        required: ['dateiname', 'inhalt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'excel_erstellen',
      description: 'Erstellt eine Excel-Datei (.xlsx) mit einem oder mehreren Tabellenblättern. Zellwerte, die mit "=" beginnen, werden als Formel gespeichert (englische Funktionsnamen, Komma als Trenner, z. B. "=SUM(B2:B10)").',
      parameters: {
        type: 'object',
        properties: {
          dateiname: { type: 'string', description: 'z. B. "Haushaltsbuch.xlsx"' },
          diagramm: EXCEL_DIAGRAMM_PARAM,
          blaetter: {
            type: 'array',
            description: 'Liste der Tabellenblätter',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                spalten: { type: 'array', items: { type: 'string' }, description: 'Spaltenüberschriften' },
                zeilen: { type: 'array', items: { type: 'array', items: {} }, description: 'Datenzeilen, jede Zeile ist eine Liste von Werten' }
              },
              required: ['name', 'spalten', 'zeilen']
            }
          }
        },
        required: ['dateiname', 'blaetter']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'dateien_auflisten',
      description: 'Listet die Dateien im eigenen Dateien-Ordner auf.',
      parameters: { type: 'object', properties: { unterordner: { type: 'string', description: 'optional' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'datei_lesen',
      description: 'Liest eine Datei aus dem eigenen Dateien-Ordner (Text, Code, .docx, .xlsx), z. B. um sie zu überarbeiten.',
      parameters: { type: 'object', properties: { dateiname: { type: 'string' } }, required: ['dateiname'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'merken',
      description: 'Speichert eine dauerhafte Notiz im Gedächtnis (z. B. Vorlieben, Projekte, wichtige Fakten), die in künftigen Chats verfügbar ist. Nur verwenden, wenn der Nutzer es möchte oder es eindeutig dauerhaft nützlich ist.',
      parameters: { type: 'object', properties: { text: { type: 'string', description: 'Die Notiz in einem Satz' } }, required: ['text'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'vergessen',
      description: 'Löscht eine Notiz aus dem Gedächtnis anhand ihrer Nummer.',
      parameters: { type: 'object', properties: { nummer: { type: 'integer' } }, required: ['nummer'] }
    }
  }
];

const WEB_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'web_suche',
      description: 'Sucht im Internet nach aktuellen Informationen (Nachrichten, Preise, Produkte, Anleitungen, Fakten nach deinem Wissensstand). Liefert Titel, Adresse und Auszug der Treffer. Für Details danach „webseite_lesen“ benutzen.',
      parameters: { type: 'object', properties: { suchbegriff: { type: 'string', description: 'Suchanfrage, kurz und präzise' } }, required: ['suchbegriff'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'webseite_lesen',
      description: 'Lädt eine Webseite und gibt ihren Text zurück, z. B. um ein Suchergebnis genauer zu lesen.',
      parameters: { type: 'object', properties: { url: { type: 'string', description: 'Vollständige Adresse (https://…)' } }, required: ['url'] }
    }
  }
];

const PC_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'befehl_ausfuehren',
      description: 'Führt einen Befehl auf dem PC des Nutzers aus (Windows: PowerShell, Mac: zsh) und gibt die Ausgabe zurück. Der Nutzer muss jeden Befehl freigeben. Nutze es, um Informationen abzufragen (z. B. Dateien suchen, Systeminfos), Programme auszuführen oder Aufgaben zu erledigen. Erkläre vorher kurz, was der Befehl tut. Keine Befehle, die Daten löschen, ohne dass der Nutzer genau das verlangt hat.',
      parameters: {
        type: 'object',
        properties: {
          befehl: { type: 'string', description: 'Der vollständige Befehl' },
          zweck: { type: 'string', description: 'Ein kurzer Satz für den Nutzer: was der Befehl tut' },
          ordner: { type: 'string', description: 'Optional: Arbeitsordner (Standard: Dateien-Ordner auf dem Stick; relativ = darin, absolut nur wenn freigegeben)' }
        },
        required: ['befehl', 'zweck']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'programm_oeffnen',
      description: 'Öffnet ein Programm, eine Datei, einen Ordner oder eine Webadresse auf dem PC des Nutzers mit dem Standardprogramm (z. B. "notepad", "C:\\Users\\…\\Bericht.docx", "https://…"). Der Nutzer muss es freigeben.',
      parameters: { type: 'object', properties: { ziel: { type: 'string' }, zweck: { type: 'string', description: 'kurzer Satz für den Nutzer' } }, required: ['ziel'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'system_info',
      description: 'Gibt Betriebssystem, Benutzerordner und Shell des PCs zurück – nützlich, bevor du Befehle schreibst.',
      parameters: { type: 'object', properties: {} }
    }
  }
];

const PROJECT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'schaltplan_erstellen',
      description: 'Zeichnet einen sauberen Verdrahtungsplan (wie Fritzing) mit Stückliste und Verbindungstabelle als HTML-Datei. Gib nur Bauteile und Verbindungen an – das Zeichnen übernimmt FreeChat. Pins im Format "BAUTEIL.PIN", das Board heißt "ESP32" (z. B. "ESP32.GPIO4" → "R1.1", "LED1.K" → "ESP32.GND"). Achte auf Vorwiderstände bei LEDs, 3V3-Logik und gemeinsame Masse.',
      parameters: {
        type: 'object',
        properties: {
          dateiname: { type: 'string', description: 'z. B. "Wetterstation-Plan.html"' },
          titel: { type: 'string' },
          beschreibung: { type: 'string', description: 'Ein Satz, was die Schaltung macht' },
          board: { type: 'string', description: 'esp32-devkit, esp32-s3-zero, esp32-c3-mini, esp32-s3, esp32-c3, esp32-cam, arduino-uno …' },
          bauteile: {
            type: 'array',
            items: { type: 'object', properties: { id: { type: 'string', description: 'Kürzel, z. B. R1, LED1, SW1' }, typ: { type: 'string', description: 'z. B. Widerstand, LED, Taster, Sensor DHT22' }, wert: { type: 'string', description: 'z. B. 220 Ω, rot 5 mm' }, menge: { type: 'integer' }, hinweis: { type: 'string' } }, required: ['id', 'typ'] }
          },
          verbindungen: {
            type: 'array',
            items: { type: 'object', properties: { von: { type: 'string' }, nach: { type: 'string' }, farbe: { type: 'string', description: 'optional: rot, schwarz, blau …' }, hinweis: { type: 'string' } }, required: ['von', 'nach'] }
          },
          hinweise: { type: 'array', items: { type: 'string' }, description: 'Wichtige Aufbau-Hinweise' },
          stueckliste_excel: { type: 'boolean', description: 'zusätzlich Stückliste als Excel-Datei' }
        },
        required: ['titel', 'bauteile', 'verbindungen']
      }
    }
  }
];

const DOC_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'brief_erstellen',
      description: 'Erstellt einen Geschäftsbrief nach DIN 5008 (Kündigung, Anfrage, Widerspruch, Bewerbung …) als Word-Datei und/oder PDF. Der Absender kommt automatisch aus den Einstellungen. Schreibe nur Empfänger, Betreff und den eigentlichen Brieftext.',
      parameters: {
        type: 'object',
        properties: {
          empfaenger: { type: 'array', items: { type: 'string' }, description: 'Anschriftzeilen, z. B. ["Fitnessstudio XY GmbH", "Kundenservice", "Hauptstraße 5", "12345 Musterstadt"]' },
          betreff: { type: 'string' },
          anrede: { type: 'string', description: 'Standard: „Sehr geehrte Damen und Herren,“' },
          text: { type: 'string', description: 'Brieftext ohne Anrede und Grußformel; Absätze durch Leerzeile trennen; **fett** möglich' },
          gruss: { type: 'string', description: 'Standard: „Mit freundlichen Grüßen“' },
          datum: { type: 'string', description: 'optional, sonst heute' },
          ihr_zeichen: { type: 'string', description: 'optional, z. B. Kunden- oder Vertragsnummer' },
          anlagen: { type: 'array', items: { type: 'string' } },
          format: { type: 'string', description: 'word, pdf oder beide (Standard: beide)' },
          dateiname: { type: 'string', description: 'ohne Endung, z. B. "Kuendigung-Fitnessstudio"' }
        },
        required: ['empfaenger', 'betreff', 'text']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'pdf_erstellen',
      description: 'Erstellt eine PDF-Datei – entweder aus Markdown-Text (Überschriften, Listen, Tabellen) oder aus einer vorhandenen HTML/Markdown-Datei im Dateien-Ordner (z. B. einem Schaltplan).',
      parameters: {
        type: 'object',
        properties: {
          dateiname: { type: 'string', description: 'z. B. "Anleitung.pdf"' },
          titel: { type: 'string' },
          inhalt: { type: 'string', description: 'Markdown-Text (wenn keine Datei umgewandelt wird)' },
          aus_datei: { type: 'string', description: 'optional: vorhandene .html- oder .md-Datei, die als PDF gespeichert werden soll' }
        }
      }
    }
  }
];

const ESP32_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'esp32_einrichten',
      description: 'Richtet einmalig die ESP32-Werkzeuge (arduino-cli + ESP32-Boardpaket, ca. 6 GB, ca. 8 GB müssen frei sein) im FreeChat-Ordner ein. Nur nötig, wenn ein anderes ESP32-Werkzeug meldet, dass sie fehlen. Dauert 5–30 Minuten.',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'esp32_ports',
      description: 'Listet angeschlossene ESP32/Arduino-Boards und ihre Ports (z. B. COM5) auf.',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'esp32_programmieren',
      description: 'Speichert einen Arduino-Sketch (.ino), installiert benötigte Bibliotheken, kompiliert ihn und lädt ihn auf den angeschlossenen ESP32 (Hochladen nur nach Freigabe). Bei Kompilierfehlern bekommst du die Fehlermeldungen zurück – dann korrigiere den Code und rufe das Werkzeug erneut auf.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Projektname ohne Leerzeichen, z. B. "wetterstation"' },
          code: { type: 'string', description: 'Vollständiger Arduino-Code (setup/loop)' },
          board: { type: 'string', description: 'esp32 (Standard), esp32-s3, esp32-s3-zero, esp32-c3, esp32-c6, esp32-cam oder vollständiger FQBN' },
          port: { type: 'string', description: 'optional, z. B. COM5 – sonst automatisch' },
          bibliotheken: { type: 'array', items: { type: 'string' }, description: 'Namen aus dem Arduino-Bibliotheksverwalter, z. B. "DHT sensor library", "Adafruit SSD1306"' },
          hochladen: { type: 'boolean', description: 'false = nur kompilieren/prüfen' }
        },
        required: ['name', 'code']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'serieller_monitor',
      description: 'Liest einige Sekunden die serielle Ausgabe (Serial.print) des ESP32 mit – zum Prüfen, ob das Programm läuft.',
      parameters: { type: 'object', properties: { port: { type: 'string' }, baud: { type: 'integer', description: 'Standard 115200' }, sekunden: { type: 'integer', description: '2–60, Standard 8' } } }
    }
  }
];

class ToolRunner {
  constructor(store, { fetchImpl } = {}) {
    this.store = store;
    this.fetchImpl = fetchImpl;
    this.chatAllow = new Map(); // chatId -> Set(Art), für „Für diesen Chat erlauben“
    this.extras = new Extras(this);
    this.agent = new Agent(this);
    this.activeCtx = null;
    this.extraNames = this.extras.names();
  }

  // Fragt den Nutzer. Liefert true/false. Gefährliche Aktionen werden immer einzeln gefragt.
  async ask(ctx, req) {
    if (!ctx || !ctx.permit) return false;
    const allowed = this.chatAllow.get(ctx.chatId) || new Set();
    if (!req.danger && allowed.has(req.kind)) return true;
    const answer = await ctx.permit(req);
    if (answer === 'chat' && !req.danger) { allowed.add(req.kind); this.chatAllow.set(ctx.chatId, allowed); }
    return answer === 'once' || answer === 'chat';
  }

  resolveSafe(name, { mustExist = false } = {}) {
    if (!name || typeof name !== 'string') throw new Error('Kein Dateiname angegeben');
    // Absolute Pfade: nur auf dem Stick oder in ausdrücklich freigegebenen Ordnern (Arbeitsmodus)
    if (/^[a-zA-Z]:[\\/]/.test(name) || (process.platform !== 'win32' && name.startsWith('/'))) {
      const ctx = this.activeCtx || {};
      const full = path.resolve(name);
      if (this.agent.allowedAbs(full, ctx.chatId, ctx.settings)) {
        if (mustExist && !fs.existsSync(full)) throw new Error('Datei nicht gefunden: ' + full);
        return full;
      }
      // Im Arbeitsmodus klar ablehnen (das Modell soll um Freigabe bitten); sonst wie bisher sicher in den Dateien-Ordner umleiten
      if (ctx.settings && agentActive(ctx.settings)) throw new Error('Pfad außerhalb des Sticks ist nicht freigegeben – zuerst mit „ordner_freigeben“ um Erlaubnis bitten oder im Dateien-Ordner arbeiten (relativer Pfad).');
    }
    let clean = name.replace(/\\/g, '/').replace(/^[a-zA-Z]:/, '').replace(/^\/+/, '');
    clean = clean.split('/').map(seg => seg.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim()).filter(seg => seg && seg !== '.' && seg !== '..').join('/');
    if (!clean) throw new Error('Ungültiger Dateiname');
    const full = path.resolve(this.store.filesDir, clean);
    const root = path.resolve(this.store.filesDir) + path.sep;
    if (!full.startsWith(root)) throw new Error('Pfad außerhalb des Dateien-Ordners ist nicht erlaubt');
    if (mustExist && !fs.existsSync(full)) throw new Error('Datei nicht gefunden: ' + clean);
    return full;
  }

  uniquePath(full) {
    if (!fs.existsSync(full)) return full;
    const ext = path.extname(full), base = full.slice(0, -ext.length || undefined);
    for (let i = 2; i < 1000; i++) { const p = `${base} (${i})${ext}`; if (!fs.existsSync(p)) return p; }
    return `${base}-${Date.now()}${ext}`;
  }

  rel(full) {
    const r = path.relative(this.store.filesDir, full);
    if (r.startsWith('..') || path.isAbsolute(r)) return full; // außerhalb (freigegebener Ordner): vollständiger Pfad
    return r.split(path.sep).join('/');
  }

  withExt(name, ext) { return name.toLowerCase().endsWith(ext) ? name : name.replace(/\.[^./\\]+$/, '') + ext; }

  async run(name, rawArgs, ctx = {}) {
    let args = rawArgs;
    if (typeof rawArgs === 'string') {
      try { args = rawArgs.trim() ? JSON.parse(rawArgs) : {}; } catch { return { ok: false, fehler: 'Argumente sind kein gültiges JSON' }; }
    }
    args = args || {};
    this.activeCtx = ctx;
    try {
      switch (name) {
        case 'datei_erstellen': return this.writeText(args);
        case 'word_erstellen': return await this.writeWord(args);
        case 'excel_erstellen': return await this.writeExcel(args, ctx);
        case 'dateien_auflisten': return this.list(args);
        case 'datei_lesen': return await this.read(args);
        case 'merken': return this.remember(args);
        case 'vergessen': return this.forget(args);
        case 'web_suche': return await webSearch(args.suchbegriff || args.query, { braveKey: ctx.settings && ctx.settings.braveKey, fetchImpl: this.fetchImpl || fetch });
        case 'webseite_lesen': return await readPage(args.url, { fetchImpl: this.fetchImpl || fetch });
        case 'system_info': return { ok: true, ...pc.systemInfo() };
        case 'schaltplan_erstellen': return await this.schematic(args);
        case 'brief_erstellen': return await this.letter(args, ctx);
        case 'pdf_erstellen': return await this.pdf(args, ctx);
        case 'esp32_einrichten': {
          if (!ctx.esp32) return { ok: false, fehler: 'ESP32-Werkzeuge nicht verfügbar' };
          if (ctx.esp32.status().eingerichtet) return { ok: true, hinweis: 'Schon eingerichtet', ...ctx.esp32.status() };
          const ok = await this.ask(ctx, { kind: 'esp32-setup', title: 'ESP32-Werkzeuge einrichten', purpose: 'Lädt arduino-cli und das ESP32-Boardpaket (ca. 1,6 GB Download, entpackt ca. 6 GB) in den FreeChat-Ordner auf dem Stick. Dauert 5–30 Minuten.', detail: ctx.esp32.root });
          if (!ok) return { ok: false, fehler: 'Der Nutzer hat die Einrichtung abgelehnt.' };
          return await ctx.esp32.setup(ctx.progress);
        }
        case 'esp32_ports': return ctx.esp32 ? await ctx.esp32.ports() : { ok: false, fehler: 'nicht verfügbar' };
        case 'esp32_programmieren': {
          if (!ctx.esp32) return { ok: false, fehler: 'nicht verfügbar' };
          const upload = args.hochladen !== false;
          if (upload) {
            const ok = await this.ask(ctx, { kind: 'esp32', title: 'Programm auf den ESP32 laden', purpose: `Sketch „${args.name}“ kompilieren und ${args.port ? 'auf ' + args.port : 'auf den angeschlossenen ESP32'} hochladen` + ((args.bibliotheken || []).length ? ` (Bibliotheken: ${args.bibliotheken.join(', ')})` : ''), detail: String(args.code || '').slice(0, 1500) + (String(args.code || '').length > 1500 ? '\n…' : '') });
            if (!ok) return { ok: false, fehler: 'Der Nutzer hat das Hochladen abgelehnt. (Mit hochladen=false kannst du nur kompilieren.)' };
          }
          return await ctx.esp32.build({ ...args, hochladen: upload }, ctx.progress);
        }
        case 'serieller_monitor': return ctx.esp32 ? await ctx.esp32.monitor(args) : { ok: false, fehler: 'nicht verfügbar' };
        case 'befehl_ausfuehren': {
          const cmd = String(args.befehl || '').trim();
          if (!cmd) return { ok: false, fehler: 'Kein Befehl' };
          const danger = pc.isDangerous(cmd);
          // Arbeitsordner: standardmäßig der Dateien-Ordner auf dem Stick; fremde Ordner nur, wenn freigegeben
          let cwd = this.store.filesDir;
          if (args.ordner) {
            try { cwd = this.resolveSafe(String(args.ordner)); } catch (e) { return { ok: false, fehler: e.message }; }
            if (!fs.existsSync(cwd)) fs.mkdirSync(cwd, { recursive: true });
          }
          const ok = await this.ask(ctx, { kind: 'befehl', title: 'Befehl ausführen', purpose: args.zweck || '', detail: cmd, extra: 'Ordner: ' + (cwd === this.store.filesDir ? 'Dateien (Stick)' : cwd), danger });
          if (!ok) return { ok: false, fehler: 'Der Nutzer hat diesen Befehl abgelehnt. Frage nach, was er stattdessen möchte.' };
          // portable Werkzeuge auf dem Stick direkt aufrufbar machen; mit Turbo auch alle Zwischenspeicher auf den Stick und längere Laufzeit
          const turbo = isTurbo(ctx.settings);
          const env = commandEnv(this.agent.werkzeuge(), turbo);
          const minutes = turbo ? Math.max(1, Math.min(20, Number(args.max_minuten) || 2)) : 2;
          return await pc.runCommand(cmd, { cwd, env, timeoutMs: minutes * 60e3, maxChars: turbo ? 20000 : 12000, signal: ctx.signal });
        }
        case 'programm_oeffnen': {
          const ok = await this.ask(ctx, { kind: 'oeffnen', title: 'Öffnen', purpose: args.zweck || '', detail: String(args.ziel || '') });
          if (!ok) return { ok: false, fehler: 'Der Nutzer hat das Öffnen abgelehnt.' };
          return await pc.openTarget(args.ziel);
        }
        default:
          if (name.startsWith('mcp_') && ctx.mcp && ctx.mcp.resolve(name)) {
            const r = ctx.mcp.resolve(name);
            const ok = await this.ask(ctx, { kind: 'mcp:' + r.server, title: `MCP-Werkzeug „${r.tool}“ (${r.server})`, purpose: '', detail: JSON.stringify(args, null, 2).slice(0, 2000) });
            if (!ok) return { ok: false, fehler: 'Der Nutzer hat die Ausführung abgelehnt.' };
            return await ctx.mcp.call(name, args);
          }
          if (this.extraNames.has(name)) return await this.extras.run(name, args, ctx);
          if (this.agent.has(name)) {
            if (!agentActive(ctx.settings || {})) return { ok: false, fehler: 'Der Arbeitsmodus ist nicht aktiv (Turbo-Modell wählen oder in den Einstellungen einschalten).' };
            return await this.agent.run(name, args, ctx);
          }
          if (SCREEN_TOOLS.some(t => t.function.name === name)) {
            if (!ctx.screen || !(ctx.settings && ctx.settings.erweiterungen && ctx.settings.erweiterungen.bildschirm)) return { ok: false, fehler: 'Bildschirmsteuerung ist ausgeschaltet (Einstellungen → Verhalten → Erweiterungen).' };
            return await ctx.screen.run(name, args, req => this.ask(ctx, req), ctx.chatId);
          }
          return { ok: false, fehler: 'Unbekanntes Werkzeug: ' + name };
      }
    } catch (e) {
      return { ok: false, fehler: e.message || String(e) };
    }
  }

  async letter(args, ctx) {
    const absender = ctx.settings && ctx.settings.absender;
    const fmt = String(args.format || 'beide').toLowerCase();
    const base = String(args.dateiname || ('Brief-' + String(args.betreff || 'Schreiben'))).replace(/\.(docx|pdf)$/i, '').replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'Brief';
    const out = { ok: true, art: 'brief' };
    if (fmt !== 'pdf') {
      const { L, doc } = letterDocx(args, absender);
      const full = this.uniquePath(this.resolveSafe(base + '.docx'));
      fs.writeFileSync(full, await docx.Packer.toBuffer(doc));
      out.datei = this.rel(full);
      if (L.usedPlaceholder) out.hinweis = 'Absender ist noch der Platzhalter „Max Mustermann“ – unter Einstellungen → Absender den eigenen Absender eintragen.';
    }
    if (fmt !== 'word') {
      if (!ctx.toPdf) { out.pdf_fehler = 'PDF-Erzeugung hier nicht verfügbar'; }
      else {
        const { L, html } = letterHtml(args, absender);
        const full = this.uniquePath(this.resolveSafe(base + '.pdf'));
        fs.writeFileSync(full, await ctx.toPdf(html, { margins: 'none' }));
        if (out.datei) out.pdf = this.rel(full); else out.datei = this.rel(full);
        if (L.usedPlaceholder) out.hinweis = 'Absender ist noch der Platzhalter „Max Mustermann“ – unter Einstellungen → Absender den eigenen Absender eintragen.';
      }
    }
    return out;
  }

  async pdf(args, ctx) {
    if (!ctx.toPdf) return { ok: false, fehler: 'PDF-Erzeugung ist hier nicht verfügbar' };
    let html, name = args.dateiname;
    if (args.aus_datei) {
      const src = this.resolveSafe(args.aus_datei, { mustExist: true });
      const ext = path.extname(src).toLowerCase();
      if (ext === '.html' || ext === '.htm') html = fs.readFileSync(src, 'utf8');
      else if (ext === '.md' || ext === '.txt') html = markdownPage(args.titel || path.basename(src, ext), fs.readFileSync(src, 'utf8'));
      else return { ok: false, fehler: 'Nur .html, .md oder .txt können umgewandelt werden (Word-Dateien bitte als Text neu erstellen lassen).' };
      name = name || path.basename(src, ext) + '.pdf';
    } else {
      if (!args.inhalt) return { ok: false, fehler: 'Kein Inhalt angegeben' };
      html = markdownPage(args.titel, args.inhalt);
      name = name || (String(args.titel || 'Dokument').replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-') + '.pdf');
    }
    const full = this.uniquePath(this.resolveSafe(this.withExt(name, '.pdf')));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, await ctx.toPdf(html, { margins: args.aus_datei ? 'default' : 'none' }));
    return { ok: true, datei: this.rel(full), art: 'pdf' };
  }

  async schematic(args) {
    let name = args.dateiname || (String(args.titel || 'Schaltplan').replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-') + '.html');
    const full = this.uniquePath(this.resolveSafe(this.withExt(name, '.html')));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const r = buildSchematic(args);
    fs.writeFileSync(full, r.html, 'utf8');
    const out = { ok: true, datei: this.rel(full), art: 'html', bauteile: r.bauteile, verbindungen: r.verbindungen };
    if (args.stueckliste_excel) {
      const x = await this.writeExcel({ dateiname: full.replace(/\.html$/i, '-Stueckliste.xlsx').split(path.sep).pop(), blaetter: [{ name: 'Stückliste', spalten: ['Pos.', 'Kürzel', 'Bauteil', 'Wert', 'Menge', 'Hinweis'], zeilen: r.bom.map(b => [b.pos, b.id, b.bauteil, b.wert, b.menge, b.hinweis]) }] });
      out.stueckliste = x.datei;
    }
    return out;
  }

  writeText({ dateiname, inhalt }) {
    const full = this.uniquePath(this.resolveSafe(dateiname));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(inhalt ?? ''), 'utf8');
    return { ok: true, datei: this.rel(full), art: 'datei' };
  }

  async writeWord({ dateiname, inhalt }) {
    const full = this.uniquePath(this.resolveSafe(this.withExt(dateiname, '.docx')));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const doc = buildDocx(String(inhalt || ''));
    const buf = await docx.Packer.toBuffer(doc);
    fs.writeFileSync(full, buf);
    return { ok: true, datei: this.rel(full), art: 'word' };
  }

  async writeExcel({ dateiname, blaetter, diagramm }, ctx = {}) {
    const full = this.uniquePath(this.resolveSafe(this.withExt(dateiname, '.xlsx')));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'FreeChat';
    const sheets = Array.isArray(blaetter) && blaetter.length ? blaetter : [{ name: 'Tabelle1', spalten: [], zeilen: [] }];
    const used = new Set();
    for (const b of sheets) {
      let nm = String(b.name || 'Tabelle').replace(/[\\/*?:[\]]/g, ' ').slice(0, 31) || 'Tabelle';
      while (used.has(nm.toLowerCase())) nm = (nm.slice(0, 28) + ' ' + (used.size + 1));
      used.add(nm.toLowerCase());
      const ws = wb.addWorksheet(nm);
      const header = Array.isArray(b.spalten) ? b.spalten.map(String) : [];
      if (header.length) {
        const r = ws.addRow(header);
        r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        r.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3A3A38' } }; });
        ws.views = [{ state: 'frozen', ySplit: 1 }];
      }
      for (const row of (Array.isArray(b.zeilen) ? b.zeilen : [])) {
        const vals = (Array.isArray(row) ? row : [row]).map(toCellValue);
        ws.addRow(vals);
      }
      ws.columns.forEach((col, i) => {
        let max = header[i] ? header[i].length : 8;
        col.eachCell({ includeEmpty: false }, c => {
          const v = c.value && c.value.formula ? 12 : String(c.value ?? '').length;
          if (v > max) max = v;
        });
        col.width = Math.min(60, Math.max(10, max + 2));
      });
    }
    let chart;
    if (diagramm && diagramm.typ) { try { chart = (await addChart(wb, diagramm, ctx.renderPng)).eingefuegt ? 'eingefügt' : 'nicht möglich'; } catch (e) { chart = 'Fehler: ' + e.message; } }
    await wb.xlsx.writeFile(full);
    return { ok: true, datei: this.rel(full), art: 'excel', diagramm: chart };
  }

  list({ unterordner } = {}) {
    const base = unterordner ? this.resolveSafe(unterordner, { mustExist: true }) : this.store.filesDir;
    const out = [];
    const walk = (dir, depth) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); }
        else { const st = fs.statSync(p); out.push({ datei: this.rel(p), groesse: st.size, geaendert: st.mtime.toISOString().slice(0, 16).replace('T', ' ') }); }
        if (out.length >= 300) return;
      }
    };
    walk(base, 0);
    return { ok: true, anzahl: out.length, dateien: out };
  }

  async read({ dateiname }) {
    const full = this.resolveSafe(dateiname, { mustExist: true });
    const ext = path.extname(full).toLowerCase();
    let text;
    if (ext === '.docx') text = await readDocxText(full);
    else if (ext === '.xlsx') {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(full);
      text = wb.worksheets.map(ws => {
        const lines = [`## Blatt: ${ws.name}`];
        const cols = Math.max(1, ws.columnCount);
        lines.push('Zeile | ' + Array.from({ length: cols }, (_, k) => String.fromCharCode(65 + (k % 26)).padStart(k >= 26 ? 2 : 1, String.fromCharCode(64 + Math.floor(k / 26)))).join(' | '));
        ws.eachRow(r => lines.push(r.number + ' | ' + Array.from({ length: cols }, (_, k) => { const v = r.getCell(k + 1).value; return (v && v.formula) ? '=' + v.formula : (v && v.result !== undefined ? v.result : (v && v.richText) ? v.richText.map(t => t.text).join('') : v ?? ''); }).join(' | ')));
        return lines.join('\n');
      }).join('\n\n');
    } else {
      const buf = fs.readFileSync(full);
      if (buf.includes(0)) return { ok: false, fehler: 'Binärdatei, kann nicht als Text gelesen werden' };
      text = buf.toString('utf8');
    }
    const max = 40000;
    return { ok: true, datei: this.rel(full), inhalt: text.length > max ? text.slice(0, max) + '\n…(gekürzt)' : text };
  }

  remember({ text }) {
    const t = String(text || '').trim();
    if (!t) return { ok: false, fehler: 'Leere Notiz' };
    const mem = this.store.getMemory();
    if (mem.some(m => m.text.toLowerCase() === t.toLowerCase())) return { ok: true, hinweis: 'War schon gespeichert' };
    mem.push({ text: t.slice(0, 500), datum: new Date().toISOString().slice(0, 10) });
    this.store.saveMemory(mem.slice(-200));
    return { ok: true, nummer: mem.length, art: 'gedaechtnis' };
  }

  forget({ nummer }) {
    const mem = this.store.getMemory();
    const i = Number(nummer) - 1;
    if (!(i >= 0 && i < mem.length)) return { ok: false, fehler: 'Keine Notiz mit dieser Nummer' };
    const [removed] = mem.splice(i, 1);
    this.store.saveMemory(mem);
    return { ok: true, geloescht: removed.text, art: 'gedaechtnis' };
  }
}

function toCellValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  if (s.startsWith('=') && s.length > 1) return { formula: s.slice(1) };
  const num = s.trim().replace(/\s/g, '');
  if (/^-?\d+([.,]\d+)?$/.test(num) && !/^0\d/.test(num)) return Number(num.replace(',', '.'));
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(num)) return Number(num.replace(/\./g, '').replace(',', '.'));
  return s;
}

// --- Word-Erzeugung aus einfachem Markdown ---
function inlineRuns(text, base = {}) {
  const runs = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push(new docx.TextRun({ text: text.slice(last, m.index), ...base }));
    const tok = m[0];
    if (tok.startsWith('**')) runs.push(new docx.TextRun({ text: tok.slice(2, -2), bold: true, ...base }));
    else if (tok.startsWith('`')) runs.push(new docx.TextRun({ text: tok.slice(1, -1), font: 'Consolas', ...base }));
    else runs.push(new docx.TextRun({ text: tok.slice(1, -1), italics: true, ...base }));
    last = m.index + tok.length;
  }
  if (last < text.length) runs.push(new docx.TextRun({ text: text.slice(last), ...base }));
  return runs.length ? runs : [new docx.TextRun({ text: '', ...base })];
}

function buildDocx(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const children = [];
  let para = [];
  let numberedInstance = 0, inNumbered = false;
  const flush = () => {
    if (para.length) { children.push(new docx.Paragraph({ children: inlineRuns(para.join(' ')), spacing: { after: 160 } })); para = []; }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!/^\d+[.)]\s+/.test(t)) inNumbered = false;
    if (!t) { flush(); continue; }
    let m;
    if ((m = t.match(/^(#{1,3})\s+(.*)$/))) {
      flush();
      const lvl = [docx.HeadingLevel.HEADING_1, docx.HeadingLevel.HEADING_2, docx.HeadingLevel.HEADING_3][m[1].length - 1];
      children.push(new docx.Paragraph({ heading: lvl, children: inlineRuns(m[2].replace(/\*\*/g, '')) }));
    } else if ((m = t.match(/^[-*•]\s+(.*)$/))) {
      flush();
      const level = Math.min(2, Math.floor((line.match(/^\s*/)[0].length) / 2));
      children.push(new docx.Paragraph({ bullet: { level }, children: inlineRuns(m[1]) }));
    } else if ((m = t.match(/^\d+[.)]\s+(.*)$/))) {
      flush();
      if (!inNumbered) { numberedInstance++; inNumbered = true; }
      children.push(new docx.Paragraph({ numbering: { reference: 'nummern', level: 0, instance: numberedInstance }, children: inlineRuns(m[1]) }));
    } else if (t.startsWith('|')) {
      flush();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        if (!cells.every(c => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--;
      const cols = Math.max(...rows.map(r => r.length));
      children.push(new docx.Table({
        width: { size: 100, type: docx.WidthType.PERCENTAGE },
        rows: rows.map((r, ri) => new docx.TableRow({
          tableHeader: ri === 0,
          children: Array.from({ length: cols }, (_, ci) => new docx.TableCell({
            shading: ri === 0 ? { fill: 'E7E6E2', type: docx.ShadingType.CLEAR, color: 'auto' } : undefined,
            children: [new docx.Paragraph({ children: inlineRuns(r[ci] || '', ri === 0 ? { bold: true } : {}) })]
          }))
        }))
      }));
      children.push(new docx.Paragraph({ text: '' }));
    } else if (/^(-{3,}|\*{3,})$/.test(t)) {
      flush();
      children.push(new docx.Paragraph({ border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, children: [] }));
    } else {
      para.push(t);
    }
  }
  flush();
  if (!children.length) children.push(new docx.Paragraph({ text: '' }));
  return new docx.Document({
    creator: 'FreeChat',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: { config: [{ reference: 'nummern', levels: [{ level: 0, format: docx.LevelFormat.DECIMAL, text: '%1.', alignment: docx.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1417, bottom: 1134, left: 1417, right: 1417 } } }, children }]
  });
}

async function readDocxText(file) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file('word/document.xml').async('string');
  return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
}

// Alle Werkzeuge passend zu den Einstellungen
function buildToolDefs(settings, mcp, opts = {}) {
  const defs = [...TOOL_DEFS];
  if (settings.webSearch !== false) defs.push(...WEB_TOOLS);
  if (settings.pcControl === 'ask') defs.push(...PC_TOOLS);
  // Lokale Modelle: nur Werkzeuge, die zur Aufgabe passen – weniger Auswahl = weniger Fehlgriffe
  const lokal = !!(settings.fixedModel && settings.fixedModel.startsWith('lokal:')) && typeof opts.text === 'string';
  const t = lokal ? opts.text.toLowerCase() : '';
  const want = re => !lokal || re.test(t);
  defs.push(...DOC_TOOLS.filter(d => d.function.name !== 'brief_erstellen' || want(/brief|kündig|schreiben an|anschreiben|din/)));
  if (want(/schaltplan|esp|arduino|platine|schaltung|sensor|led|stückliste|bauteil/)) defs.push(...PROJECT_TOOLS);
  if (settings.esp32Tools !== false && want(/esp|arduino|board|mikrocontroller|flash|seriell|com\d|sketch|firmware/)) defs.push(...ESP32_TOOLS);
  for (const d of extraToolDefs(settings)) {
    const n = d.function.name;
    if (!lokal) { defs.push(d); continue; }
    if (/minecraft|ls_mod/.test(n) && !want(/minecraft|mod|ls25|landwirtschaft|farming|add-?on/)) continue;
    if (/powerpoint|word_bearbeiten|excel_bearbeiten|email|termin|pdf_aus|qr/.test(n) && !want(/powerpoint|präsentation|folie|word|excel|tabelle|mail|termin|kalender|qr|pdf|dokument|docx|xlsx|pptx/)) continue;
    if (/erinnerung/.test(n) && !want(/erinner|wecker|timer|später|morgen|uhr/)) continue;
    defs.push(d);
  }
  if (settings.erweiterungen && settings.erweiterungen.bildschirm) defs.push(...SCREEN_TOOLS);
  if (agentActive(settings)) defs.push(...AGENT_TOOLS.filter(t => settings.pcControl === 'ask' || !['software_installieren', 'ordner_freigeben'].includes(t.function.name)));
  if (isTurbo(settings)) {
    defs.push(...DEV_TOOLS);
    // Turbo: befehl_ausfuehren mit längerer Laufzeit (npm install, Builds)
    const i = defs.findIndex(d => d.function.name === 'befehl_ausfuehren');
    if (i >= 0) {
      const d = JSON.parse(JSON.stringify(defs[i]));
      d.function.parameters.properties.max_minuten = { type: 'integer', description: 'Turbo: maximale Laufzeit in Minuten (1–20, Standard 2) – z. B. 15 für npm install oder Builds' };
      defs[i] = d;
    }
  }
  if (mcp && settings.mcpEnabled !== false) defs.push(...mcp.toolDefs());
  return defs;
}

module.exports = { TOOL_DEFS, DOC_TOOLS, WEB_TOOLS, PC_TOOLS, PROJECT_TOOLS, ESP32_TOOLS, buildToolDefs, ToolRunner, buildDocx, readDocxText };
