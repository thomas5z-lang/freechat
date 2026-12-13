<p align="center"><img src="build/icon.png" width="96" alt="FreeChat"></p>

<h1 align="center">FreeChat</h1>
<p align="center">Kleiner KI-Chat im Stil von Claude Desktop – mit <b>kostenlosen</b> Online-Modellen, die automatisch wechseln, sobald eins sein Limit erreicht.<br>
Portabel für den USB-Stick, ohne Abo, ohne Telemetrie. Von <b>ZeroCool</b>, gebaut mit Claude.</p>
<p align="center"><b><a href="docs/ANLEITUNG.md">Anleitung für Einsteiger (Deutsch)</a> · <a href="docs/GUIDE.md">Beginner's Guide (English)</a></b></p>

<p align="center">Läuft unter <b>Windows 10/11</b>. Mac und Linux werden (noch) nicht unterstützt.</p>

<p align="center">FreeChat ist und bleibt kostenlos. Wenn es dir gefällt: <a href="https://www.paypal.com/donate/?business=thomas3.ziegler%40hotmail.de&currency_code=EUR&item_name=FreeChat"><b>☕ Spendier mir einen Kaffee</b></a></p>

<p align="center"><img src="docs/screenshot-chat.png" width="720" alt="FreeChat – Chatfenster"></p>

---

## Was FreeChat kann

- **Chatten wie mit Claude**: Chatverlauf mit Suche, Markdown, Code-Blöcke mit Kopier-Knopf, Rechtschreibprüfung (Deutsch/Englisch)
- **Kostenlose Modelle von vier Anbietern**: Google AI Studio (Gemini), Groq, OpenRouter (`:free`-Modelle) und NVIDIA (build.nvidia.com)
- **Immer das beste verfügbare Modell zuerst**: Alle Modelle sind nach Güte sortiert. Erreicht eins sein Limit, antwortet nicht oder hat einen Fehler, wechselt FreeChat still zum nächstbesten – du siehst unter jeder Antwort, wer geantwortet hat
- **Werkzeuge**: erstellt **Programme**, **kleine HTML-Seiten und Web-Tools** (mit Vorschau direkt in FreeChat), **Word-Dokumente (.docx)** und **Excel-Tabellen (.xlsx)** mit Formeln und kann Dateien wieder lesen und überarbeiten
- **Internet**: sucht im Web (kostenlos, ohne Schlüssel) und liest Webseiten – mit Quellenangabe
- **PC-Steuerung mit Freigabe**: führt Befehle aus und öffnet Programme, Dateien und Webseiten – **jede Aktion fragt vorher** („Einmal erlauben“ / „Für diesen Chat“ / „Ablehnen“), gefährliche Befehle werden rot markiert und immer einzeln abgefragt
- **Bastelprojekte**: zeichnet **Verdrahtungspläne wie Fritzing** mit **Stückliste** (auch als Excel) und **programmiert ESP32-Boards direkt**: Code schreiben, kompilieren, hochladen, seriellen Monitor lesen – Werkzeuge (arduino-cli + ESP32-Paket) liegen portabel mit auf dem Stick
- **MCP-Server**: erweiterbar wie Claude Desktop (gleiches `mcp.json`-Format), jeder Aufruf mit Freigabe
- **Lokale Modelle**: **Ollama**, **LM Studio** oder jeder OpenAI-kompatible Server – kostenlos und offline. Auf Wunsch mit **Turbo-Rechten** (Arbeitsmodus), **Nachtmodus** für große Aufgaben ohne Rückfragen und **WireGuard-Tunnel** nach Hause (ohne Installation). Getestet mit **Qwen3 14B** und **Qwen4 35B-A3B**
- **Aufträge per Datei & Rechnerverbund**: andere Programme oder KIs (z. B. Claude) können FreeChat Aufgaben geben; mehrere PCs mit Ollama arbeiten gleichzeitig an einem Projekt
- **Büro**: **PowerPoint**-Präsentationen, **Word/Excel-Dateien bearbeiten** (immer als Kopie, das Original bleibt), **E-Mail-Entwürfe** mit Anhang (öffnen sich im Mailprogramm – senden tust du selbst), **Termine** als `.ics`, **Diagramme** in Excel, **PDF aus Word/Excel**, **QR-Codes** (auch WLAN), **Briefe nach DIN 5008**
- **Alltag**: **Erinnerungen** mit Windows-Benachrichtigung, **Rechner** & Einheiten-Umrechner & Elektronik-Formeln (rechnet mit echtem Code statt zu raten), **Text aus Fotos**, **Diktieren** (über den kostenlosen Groq-Schlüssel), **Vorlagen**, Chats **anpinnen** und **durchsuchen**
- **Modding** (optional): **Minecraft-Bedrock-Add-ons** (`.mcaddon` mit fertigen Manifesten) und **Skript-Mods für den Landwirtschafts-Simulator 25** (ZIP mit `modDesc.xml`)
- **Experiment: Bildschirmsteuerung** (optional, Windows): sieht den Bildschirm und bedient Maus & Tastatur – jede Aktion mit Freigabe, Notbremse **Strg+Alt+Esc**
- **Optional Turbo**: ein eigener, *bezahlter* Schlüssel eines beliebigen OpenAI-kompatiblen Anbieters (OpenAI, Claude, OpenRouter, DeepSeek, Mistral …) – per Schalter, wird **nie automatisch** benutzt, mit monatlichem Ausgabenlimit und Kostenanzeige pro Antwort
- **Arbeitsmodus** (mit Turbo automatisch an): erledigt größere Aufgaben selbstständig in vielen Schritten mit Abhakliste, lädt Software **portabel auf den Stick**, arbeitet nur auf dem Stick – fremde Ordner und feste Installationen auf dem PC nur nach ausdrücklicher Freigabe
- **Firmennetz-tauglich**: nutzt den Netzwerkteil von Chromium – also Proxy und Zertifikate von Windows wie der Browser
- **Sicherung per Klick**: Chats, Gedächtnis, Einstellungen und Dateien als ZIP – ohne API-Schlüssel
- **Gedächtnis**: „Merk dir …“ / „Vergiss …“ – bleibt über alle Chats hinweg erhalten und ist in den Einstellungen einsehbar
- **Komplett portabel**: Programm *und* alle Daten liegen auf dem USB-Stick. Auf dem PC bleibt nichts zurück

## Herunterladen und starten

1. Unter [Releases](../../releases/latest) die Datei **`FreeChat.exe`** herunterladen und z. B. auf einen USB-Stick in einen eigenen Ordner legen. Empfohlen: **mindestens 32 GB, am besten USB 3** (die ESP32-Werkzeuge allein belegen ca. 6 GB).
2. Doppelklick auf `FreeChat.exe`.
   > Windows zeigt beim ersten Start eventuell „Der Computer wurde durch Windows geschützt“, weil FreeChat (noch) nicht kostenpflichtig signiert ist. Klicke auf **Weitere Informationen → Trotzdem ausführen**.
3. Beim ersten Start öffnen sich die Einstellungen: mindestens einen **kostenlosen API-Schlüssel** eintragen (siehe unten) – oder per **„Schlüssel aus Datei importieren“** aus einer Textdatei übernehmen.
4. Losschreiben.

Neben der `FreeChat.exe` entsteht der Ordner **`FreeChat-Daten`** mit Chats, Gedächtnis, Einstellungen und allen erstellten Dateien.

## Kostenlose API-Schlüssel

Jeder trägt seine **eigenen** Schlüssel ein – es sind keine im Programm enthalten. Einer reicht, mehrere erhöhen das tägliche Gratis-Kontingent.

| Anbieter | Schlüssel holen | Schlüssel beginnt mit | Hinweis |
|---|---|---|---|
| **Google AI Studio** | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | `AQ.` (neu) oder `AIza` (alt) | beste Gratis-Modelle (Gemini Flash), gute deutsche Antworten |
| **Groq** | [console.groq.com/keys](https://console.groq.com/keys) | `gsk_` | sehr schnell |
| **OpenRouter** | [openrouter.ai/keys](https://openrouter.ai/keys) | `sk-or-v1-` | unter *Settings → Privacy* kostenlose Modelle erlauben; mit einmalig ≥ 10 $ Guthaben steigt das Tageslimit deutlich |
| **NVIDIA** | [build.nvidia.com/settings/api-keys](https://build.nvidia.com/settings/api-keys) | `nvapi-` | große offene Modelle (Kimi, GLM …), kostenloses Startguthaben |

**Schlüssel-Import:** Liegen deine Schlüssel in einer Datei (Text, Word, Excel), erkennt FreeChat sie anhand des Anfangs automatisch und ordnet sie dem richtigen Anbieter zu.

## Wie die Automatik entscheidet

<p align="center"><img src="docs/screenshot-modelle.png" width="640" alt="Modell-Rangliste"></p>

- Jedes Modell bekommt einen **Güte-Wert** (geschätzte Intelligenz, Grundlage: Artificial Analysis Intelligence Index und Hersteller-Benchmarks, Stand Dezember 2026 – siehe [`src/ranking.js`](src/ranking.js)). Neue, noch unbekannte Modelle werden anhand ihres Namens geschätzt.
- Gefragt wird immer das **beste gerade verfügbare** Modell. Bei Limit, Fehler oder Zeitüberschreitung wird es kurz pausiert und das nächste übernimmt.
- Unter **Einstellungen → Modelle**: ★ = immer zuerst, Haken weg = nie benutzen. Alternativ nach Anbieter-Reihenfolge sortieren.
- Video-, Filter- und Router-Modelle, die nicht chatten können, werden automatisch aussortiert.

## Datenschutz

- FreeChat schickt deine Nachrichten **nur** an den Anbieter, der gerade antwortet – sonst nirgendwohin. Keine Telemetrie, keine Werbung.
- Alles bleibt im Ordner `FreeChat-Daten` neben der `.exe`: Chats, Gedächtnis, erstellte Dateien, Schlüssel und auch der interne Zwischenspeicher des Programms. Ist dort kein Schreiben möglich, startet FreeChat nicht, statt auf den PC auszuweichen.
- Die Schlüssel liegen unverschlüsselt in `FreeChat-Daten/einstellungen.json` – gib diesen Ordner nicht weiter.
- **Wichtig:** Kostenlose Modelle dürfen Eingaben je nach Anbieter zum Training verwenden. Schreib keine vertraulichen Daten hinein.

## Mit KI installieren lassen

Nutzt du Claude (Desktop-App mit Zugriff auf deinen PC) oder eine andere KI mit Terminal-Zugriff, sag einfach:

> „Richte mir FreeChat von https://github.com/thomas5z-lang/freechat ein – halte dich an die Datei AI-INSTALL.md.“

## ESP32-Projekte

Einmalig unter **Einstellungen → Verhalten → ESP32-Projekte → Jetzt einrichten** (oder einfach im Chat fragen). FreeChat lädt `arduino-cli` und das ESP32-Boardpaket (ca. 1,6 GB Download, entpackt ca. 6 GB – es müssen etwa 8 GB frei sein) in `FreeChat-Daten/werkzeuge` – danach funktioniert das Programmieren an jedem PC, an dem der Stick steckt. Auf fremden PCs braucht es höchstens den USB-Treiber des Boards (CP210x oder CH340).

Beispiel: *„Bau mir eine Wetterstation mit ESP32, DHT22 und OLED-Display – mit Schaltplan, Stückliste und Programm, und spiel es direkt auf.“*

## Videos

Kurze Erklärvideos (Deutsch, Hochformat) – Werbevideo und „FreeChat erklärt“ in 8 Teilen: [**zu den Videos**](../../releases/tag/videos)

## Geplant

- Multichat: mehrere lokale KIs (z. B. verschiedene PCs) gleichzeitig in eigenen Fenstern

- Kostenlose Code-Signatur über die SignPath Foundation (damit die Windows-Warnung entfällt)
- Lochraster-Ansicht für Schaltpläne

## Selbst bauen

Voraussetzungen: [Node.js](https://nodejs.org) 22 oder neuer, Git.

```powershell
git clone https://github.com/thomas5z-lang/freechat.git
cd freechat
npm install
npm test            # Logik-Tests mit simulierten Anbietern (ohne Internet, ohne Schlüssel)
npm start           # FreeChat direkt starten (Daten landen in .\FreeChat-Daten)
npm run build:win   # portable dist\FreeChat.exe
```

Bei jedem Versions-Tag (`v1.0.3` usw.) baut GitHub Actions automatisch die Windows-Version.

### Aufbau

| Datei | Aufgabe |
|---|---|
| `src/main.js` | Fenster, Datenordner auf dem Stick, Verbindung zur Oberfläche |
| `src/engine.js` | Modellauswahl, automatischer Wechsel, Werkzeug-Runden |
| `src/providers.js` | Anbieter-Anbindung (OpenAI-kompatibel + native Gemini-Schnittstelle), Fehler-Einordnung, Schlüssel-Erkennung |
| `src/ranking.js` | Güte-Rangliste der Modelle |
| `src/tools.js` | Werkzeuge: Dateien, Word, Excel, Gedächtnis, Freigaben |
| `src/web.js` | Websuche (Bing/DuckDuckGo/Wikipedia, optional Brave) und Webseiten lesen |
| `src/pc.js` | Befehle ausführen, Programme öffnen, Erkennung gefährlicher Befehle |
| `src/schematic.js` | Verdrahtungsplan-Zeichner mit Stückliste |
| `src/esp32.js` | portable ESP32-Werkzeugkette (arduino-cli) |
| `src/mcp.js` | MCP-Client (stdio) |
| `src/renderer/` | Oberfläche im Stil von Claude Desktop |

## Haftungsausschluss

FreeChat ist ein privates, nicht-kommerzielles Hobbyprojekt und wird ohne jede Gewähr bereitgestellt (siehe [LICENSE](LICENSE)). Antworten kostenloser KI-Modelle können falsch sein – wichtige Informationen bitte prüfen. FreeChat steht in keiner Verbindung zu den genannten Anbietern und Marken. Du bist selbst dafür verantwortlich, deren Nutzungsbedingungen einzuhalten.

## Unterstützen

FreeChat ist ein Hobbyprojekt und bleibt kostenlos – ohne Werbung und ohne versteckte Funktionen. Wer mag, kann mir [einen Kaffee spendieren](https://www.paypal.com/donate/?business=thomas3.ziegler%40hotmail.de&currency_code=EUR&item_name=FreeChat). Das ist eine freiwillige Unterstützung, keine steuerlich absetzbare Spende.

## Lizenz

MIT © 2026 ZeroCool – siehe [LICENSE](LICENSE).
