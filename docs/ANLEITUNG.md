# FreeChat – Anleitung für Einsteiger

FreeChat ist ein kleiner KI-Chat, der **kostenlos** mit KI-Modellen aus dem Internet arbeitet und komplett **vom USB-Stick** läuft. Er hilft bei Büro-Kram (Briefe, Word, Excel, PowerPoint, E-Mails, Termine) und bei Hobby-Projekten (Programme, Schaltpläne, ESP32).

> **Ehrlich vorweg:** Die kostenlosen Modelle sind gut, aber schwächer als bezahlte KI. Sie machen öfter Fehler und haben Tageslimits. FreeChat wechselt deshalb automatisch zum nächsten Modell, wenn eins nicht kann. Wichtige Infos bitte immer selbst prüfen.

![FreeChat nach dem Start](bilder/start.jpg)

---

## Inhalt

1. [Erster Start](#1-erster-start)
2. [Schlüssel holen – das Wichtigste](#2-schlüssel-holen--das-wichtigste)
3. [Schlüssel in FreeChat eintragen](#3-schlüssel-in-freechat-eintragen)
4. [Chatten – so funktioniert's](#4-chatten--so-funktionierts)
5. [Was FreeChat alles kann](#5-was-freechat-alles-kann)
6. [Erweiterungen ein- und ausschalten](#6-erweiterungen-ein--und-ausschalten)
7. [ESP32 programmieren](#7-esp32-programmieren)
8. [Turbo (optional, kostet Geld)](#8-turbo-optional-kostet-geld)
9. [Eigene KI auf dem PC (Ollama / LM Studio)](#9-eigene-ki-auf-dem-pc-ollama--lm-studio)
10. [Daten, Sicherung und Datenschutz](#10-daten-sicherung-und-datenschutz)
11. [Probleme lösen](#11-probleme-lösen)

---

## 1. Erster Start

> **Welcher Stick?** Empfohlen ist ein Stick mit **mindestens 32 GB**, am besten **USB 3** (blaue Buchse oder „3.0/3.1/3.2“ auf der Packung). FreeChat selbst braucht nur rund 80 MB – aber die ESP32-Werkzeuge belegen etwa 6 GB, und deine Dateien, Downloads und Sicherungen kommen dazu. Mit USB 3 startet FreeChat außerdem spürbar schneller.

1. Den Ordner **FreeChat** auf den USB-Stick kopieren (oder auf die Festplatte, wenn du keinen Stick nutzen willst).
2. **FreeChat.exe** doppelt anklicken. Eine Installation gibt es nicht.
3. Beim allerersten Start legt FreeChat daneben den Ordner **FreeChat-Daten** an. Dort liegt alles: Chats, Gedächtnis, Einstellungen, Schlüssel und deine Dateien.

**Windows-Warnung „Der Computer wurde durch Windows geschützt“?**
Die kann kommen, wenn FreeChat aus dem Internet heruntergeladen wurde, weil das Programm (noch) nicht signiert ist. Klicke auf **„Weitere Informationen“** und dann auf **„Trotzdem ausführen“**. Vom Stick gestartet kommt die Warnung meistens gar nicht.

**Alles bleibt auf dem Stick:** FreeChat speichert nichts auf dem PC, an dem der Stick steckt. Ziehst du den Stick ab, bleibt dort nichts zurück. Ist der Stick schreibgeschützt oder voll, startet FreeChat absichtlich nicht.

---

## 2. Schlüssel holen – das Wichtigste

FreeChat bringt keine eigene KI mit. Es fragt KI-Anbieter im Internet – und dafür braucht jeder Anbieter einen **API-Schlüssel**. Das ist eine Art persönliches Passwort für die Schnittstelle. Bei allen vier Anbietern unten ist der Schlüssel **kostenlos** und es wird **keine Kreditkarte** gebraucht.

> **Empfehlung:** Hol dir mindestens **Google** und **Groq**. Damit läuft FreeChat schon sehr gut. OpenRouter und NVIDIA sind ein Bonus für mehr Auswahl.

> **Schlüssel sind wie Passwörter:** Nicht weitergeben, nicht ins Internet stellen. Ist einer doch mal in falsche Hände geraten: beim Anbieter löschen und einen neuen erstellen – das geht in einer Minute.

### 2.1 Google AI Studio (Gemini) – sehr empfehlenswert

Gute deutsche Antworten, versteht **Bilder** (Fotos, Screenshots) – wichtig für „Text aus Foto“ und die Bildschirmsteuerung.

1. Öffne **https://aistudio.google.com/apikey** und melde dich mit deinem **Google-Konto** an (z. B. dem von Gmail oder YouTube).
2. Beim ersten Mal die Nutzungsbedingungen bestätigen. Du musst mindestens 18 Jahre alt sein.
3. Klicke auf **„API-Schlüssel erstellen“** (englisch: *Create API key*). Falls gefragt wird, ein Projekt auswählen oder neu anlegen lassen.
4. Der Schlüssel erscheint – er beginnt mit **`AIza…`** oder **`AQ.…`**. Auf **Kopieren** klicken.

**Gut zu wissen:**
- Die kostenlose Stufe hat Tageslimits. Sie werden einmal am Tag zurückgesetzt – um Mitternacht US-Westküstenzeit, bei uns also um **9 Uhr morgens** (im Sommer 10 Uhr).
- In der kostenlosen Stufe darf Google deine Eingaben zur Verbesserung seiner Produkte nutzen. **Keine vertraulichen oder sehr persönlichen Daten** über Google schicken.

### 2.2 Groq – sehr schnell

Antwortet oft in unter einer Sekunde. Wird außerdem für das **Diktieren** (Mikrofon-Knopf) gebraucht.

1. Öffne **https://console.groq.com** und registriere dich (mit E-Mail, Google- oder GitHub-Konto).
2. Links im Menü auf **„API Keys“** klicken (oder direkt **https://console.groq.com/keys**).
3. **„Create API Key“** anklicken, einen Namen eingeben (z. B. *FreeChat*) und bestätigen.
4. Der Schlüssel beginnt mit **`gsk_`**. **Sofort kopieren** – Groq zeigt ihn nur dieses eine Mal an!

### 2.3 OpenRouter – viele verschiedene Modelle

Ein Schlüssel für über 20 kostenlose Modelle verschiedener Hersteller.

1. Öffne **https://openrouter.ai** und registriere dich (oben rechts *Sign in*).
2. Öffne **https://openrouter.ai/keys** und klicke **„Create Key“**. Namen eingeben (z. B. *FreeChat*), ein Kreditlimit ist nicht nötig.
3. Der Schlüssel beginnt mit **`sk-or-v1-`**. **Sofort kopieren** – er wird nur einmal angezeigt.
4. **Wichtig:** Unter **Settings → Privacy** die Nutzung der kostenlosen Modelle erlauben. Sonst sind viele *:free*-Modelle gesperrt und FreeChat meldet „Datenschutz-Einstellung bei OpenRouter blockiert dieses Modell“.

**Gut zu wissen:** Ohne Guthaben sind **50 Anfragen pro Tag** mit kostenlosen Modellen möglich. Wer einmalig mindestens 10 $ Guthaben kauft, bekommt 1.000 pro Tag – nötig ist das für FreeChat aber nicht.

### 2.4 NVIDIA – große offene Modelle

Zugang zu sehr großen Modellen wie DeepSeek, Llama, Qwen oder Kimi.

1. Öffne **https://build.nvidia.com** und klicke auf **Login** (oder bei einem beliebigen Modell auf **„Get API Key“**).
2. Mit E-Mail ein kostenloses **NVIDIA-Konto** anlegen. Dabei wirst du automatisch Mitglied im kostenlosen NVIDIA Developer Program.
3. Falls verlangt: das Konto bestätigen (E-Mail und manchmal eine SMS-Nummer).
4. Unter **https://build.nvidia.com/settings/api-keys** auf **„Generate API Key“** klicken.
5. Der Schlüssel beginnt mit **`nvapi-`**. **Sofort kopieren** – er wird nur einmal angezeigt.

**Gut zu wissen:** NVIDIA arbeitet mit einem Startguthaben (Credits). Ist es aufgebraucht, meldet der Anbieter einen Fehler und FreeChat nimmt automatisch die anderen.

---

## 3. Schlüssel in FreeChat eintragen

![Einstellungen → Schlüssel](bilder/keys.jpg)

1. Unten links auf **Einstellungen** klicken, Reiter **Schlüssel**.
2. Den kopierten Schlüssel beim passenden Anbieter einfügen (**Strg+V**).
3. **„Speichern & testen“** klicken. Nach ein paar Sekunden steht dort z. B. *„Funktioniert – 12 kostenlose Modelle gefunden“*.
4. Das für jeden Anbieter wiederholen. Fertig!

**Noch schneller:** Hast du deine Schlüssel in einer Text-, Word- oder Excel-Datei gesammelt? Dann **„Schlüssel aus Datei importieren…“** wählen. FreeChat erkennt die Schlüssel am Anfang (`AIza…`, `AQ.…`, `gsk_…`, `sk-or-v1-…`, `nvapi-…`) und trägt sie selbst ein.

**Haken neben dem Anbieter:** Nimmst du den Haken weg, benutzt FreeChat diesen Anbieter nicht mehr – der Schlüssel bleibt aber gespeichert.

---

## 4. Chatten – so funktioniert's

![Ein Chat mit erstelltem Brief](bilder/chat.jpg)

- **Schreiben und Enter drücken.** Mit **Umschalt+Enter** gibt es eine neue Zeile.
- **Modell-Auswahl** unter dem Eingabefeld: Auf **„Automatisch“** sucht FreeChat selbst das beste freie Modell aus und wechselt bei Limits oder Fehlern. Du kannst auch ein bestimmtes Modell fest auswählen.
- Unter jeder Antwort steht, **welches Modell** geantwortet hat und **wie lange** es gedauert hat. Mit **„Nochmal“** oder **„Anderes Modell“** lässt du die Antwort neu schreiben.
- **Werkzeuge** (Haken unten): Damit darf FreeChat Dateien erstellen, im Internet suchen, rechnen usw. Ohne Haken wird nur geplaudert.
- **Anhänge:** Dateien oder Bilder einfach ins Fenster ziehen, mit **Strg+V** einfügen oder über die **Büroklammer** auswählen. PDF, Word, Excel, Text, Code und Bilder werden gelesen.
- **Vorlagen** (Knopf neben der Büroklammer oder **Strg+Leertaste**): fertige Sätze für Briefe, Kündigungen, Excel, Präsentationen … Teile in **[eckigen Klammern]** sind Platzhalter – der erste ist nach dem Einfügen markiert, du kannst ihn direkt überschreiben.
- **Diktieren** (Mikrofon-Knopf): klicken, sprechen, nochmal klicken – der Text erscheint im Eingabefeld. Braucht den kostenlosen **Groq-Schlüssel**. Die Aufnahme wird dafür an Groq geschickt.
- **Chats suchen:** Das Suchfeld oben links durchsucht alle Chats, auch den Text darin.
- **Chats anpinnen:** Mit der Maus über einen Chat fahren und auf die **Stecknadel** klicken (oder Rechtsklick auf den Chat) und eine **Farbe** wählen – der Chat bleibt oben und bekommt einen farbigen Streifen. So kannst du z. B. Arbeit rot, Hobby blau und ESP32 grün markieren.
- **Gedächtnis:** Sag „**Merk dir**, dass ich Max Mustermann heiße“ – FreeChat behält das für alle Chats. Mit „**Vergiss** …“ wird es gelöscht. Alles einsehen: Einstellungen → Gedächtnis.

### Freigaben – FreeChat fragt immer

Bevor FreeChat etwas auf deinem PC tut (Befehl ausführen, Programm öffnen, Bildschirm steuern), erscheint eine Karte mit drei Knöpfen:

- **Einmal erlauben** – nur diese eine Aktion
- **Für diesen Chat** – ähnliche Aktionen in diesem Chat nicht mehr fragen
- **Ablehnen** – FreeChat tut es nicht

Gefährliche Dinge (z. B. Dateien löschen, Systemeinstellungen ändern) werden **immer einzeln** gefragt.

---

## 5. Was FreeChat alles kann

Einfach in normalen Sätzen fragen. Beispiele:

| Bereich | Beispiel-Satz |
|---|---|
| Brief nach DIN 5008 | „Schreib eine Kündigung für mein Handy-Abo bei Max Mobil zum nächstmöglichen Termin.“ |
| Word | „Mach mir ein Word-Dokument mit einer Packliste für den Urlaub.“ |
| Word bearbeiten | (Datei reinziehen) „Korrigier die Rechtschreibung.“ → es entsteht eine **Kopie** „… (bearbeitet)“, das Original bleibt |
| Excel | „Erstelle ein Haushaltsbuch mit Einnahmen, Ausgaben und Summen – mit Diagramm.“ |
| Excel bearbeiten | (Datei reinziehen) „Füg eine Spalte Gesamtpreis = Menge × Preis hinzu.“ |
| PowerPoint | „Mach mir 5 Folien über Solarstrom für Einsteiger.“ |
| PDF | „Mach aus der Word-Datei ein PDF.“ (mit installiertem Microsoft Office originalgetreu) |
| E-Mail | „Schreib eine Mail an max@beispiel.de wegen dem Termin morgen und häng den Brief an.“ → öffnet sich als **Entwurf** im Mailprogramm, **senden musst du selbst** |
| Termin | „Mach mir einen Termin am Freitag um 14 Uhr beim Zahnarzt, 30 Minuten vorher erinnern.“ → Doppelklick auf die Datei trägt ihn in Outlook/Google-Kalender ein |
| Erinnerung | „Erinnere mich in 20 Minuten an den Tee.“ (funktioniert, solange FreeChat offen ist) |
| Rechnen | „Wie viel sind 19 % von 1.250 €?“, „5 Meilen in km?“, „Vorwiderstand für eine rote LED an 5 V?“ – FreeChat rechnet mit echtem Code statt zu raten |
| QR-Code | „Mach einen QR-Code für unser Gäste-WLAN *Max-Gast* mit Passwort …“ |
| Text aus Foto | (Foto reinziehen) „Lies den Text ab und fass ihn zusammen.“ – braucht ein Modell mit Bilderkennung (Google) |
| Internet | „Was gibt es Neues zu …?“ – FreeChat sucht und nennt die Quellen |
| Programme | „Programmier mir ein kleines Python-Programm, das …“ |
| Webseiten / Tools | „Bau mir eine kleine HTML-Seite mit einem Stundenplan.“ – mit **Vorschau**-Knopf |
| Schaltplan | „Zeichne einen Verdrahtungsplan für eine ESP32-Wetterstation mit BME280 und Stückliste.“ |
| ESP32 | „Schreib ein Programm, das die LED blinken lässt, und spiel es auf.“ → siehe Kapitel 7 |

**Wo liegen meine Dateien?** Unten links auf **„Meine Dateien“** klicken. Unter jeder erstellten Datei gibt es außerdem die Knöpfe **Öffnen** und **Im Ordner**.

**Absender für Briefe:** Einstellungen → **Absender** einmal ausfüllen. Bis dahin steht „Max Mustermann“ als Platzhalter im Brief.

---

## 6. Erweiterungen ein- und ausschalten

![Einstellungen → Verhalten → Erweiterungen](bilder/ext.jpg)

Unter **Einstellungen → Verhalten → Erweiterungen**:

- **Büro** (an): PowerPoint, Word/Excel bearbeiten, E-Mail-Entwürfe, Termine, Diagramme, PDF, QR-Codes
- **Alltag** (an): Erinnerungen, Rechner & Umrechner, Elektronik-Formeln
- **Modding** (aus): Minecraft-Bedrock-Add-ons (`.mcaddon`, Doppelklick importiert sie) und Mods für den Landwirtschafts-Simulator 25
- **Bildschirmsteuerung – Experiment** (aus): FreeChat sieht den Bildschirm und bedient Maus und Tastatur. Jede Aktion wird erfragt. **Notbremse: Strg+Alt+Esc** oder die Maus in die **linke obere Ecke** schieben. Braucht ein Modell mit Bilderkennung (Google). Passwörter, Käufe oder Löschungen macht FreeChat dabei nie.

> **Tipp:** Schalte nur ein, was du brauchst. Je weniger Werkzeuge, desto zuverlässiger arbeiten die kostenlosen Modelle.

Außerdem dort: **Design** (Dunkel, Hell oder wie Windows), die **Akzentfarbe** (Farbpalette oder eigene Farbe – wirkt sofort), die **Sprache** (Deutsch oder English – die KI antwortet dann auch auf Englisch; diese Anleitung gibt es bisher nur auf Deutsch) und deine **Vorlagen** bearbeiten.

---

## 7. ESP32 programmieren

FreeChat kann Programme für den ESP32 schreiben, übersetzen und direkt aufspielen.

1. **Einmal einrichten:** Einstellungen → Verhalten → ESP32-Projekte → **„Jetzt einrichten“** (oder FreeChat einfach darum bitten). Das lädt einmalig rund **1,6 GB** herunter und belegt entpackt etwa **6 GB** auf dem Stick – es dauert je nach Internet 5–30 Minuten. Es müssen etwa **8 GB frei** sein, sonst bricht FreeChat vorher mit einem Hinweis ab (Anzeige unten links).
2. Den ESP32 mit einem **Daten-USB-Kabel** anstecken. Reine Ladekabel funktionieren nicht!
3. Sagen, was du willst – z. B. „Lass die LED an Pin 2 blinken und spiel es auf“. FreeChat fragt vor dem Aufspielen nach.
4. Mit „Zeig mir die Ausgabe vom seriellen Monitor“ siehst du, was der ESP32 meldet.

**Wird der ESP32 nicht erkannt?**
- Anderes Kabel probieren (das ist die häufigste Ursache).
- Ältere Boards brauchen einen USB-Treiber (**CP210x** oder **CH340**) – der Name steht meist auf dem kleinen Chip neben der USB-Buchse.
- ESP32-S3 / C3 (z. B. „Zero“-Boards): **BOOT-Taste gedrückt halten**, dann einstecken, dann loslassen.

---

## 8. Turbo (optional, kostet Geld)

![Einstellungen → Turbo](bilder/turbo.jpg)

Für schwierige Aufgaben kannst du **optional** ein bezahltes Modell nutzen (z. B. von OpenAI, Claude, OpenRouter, DeepSeek oder Mistral). FreeChat bleibt ohne Turbo komplett kostenlos.

1. Einstellungen → **Turbo** → den **Schalter** auf **An** stellen. Er wirkt sofort, Speichern ist nicht nötig.
2. Oben einen **Anbieter antippen** – die Adresse wird automatisch eingetragen. Über **„Schlüssel holen“** kommst du zur Seite des Anbieters.
3. Den bezahlten Schlüssel einfügen und **„Anbieter speichern & testen“**.
4. **Monatslimit** in US-Dollar festlegen (speichert sich von selbst). FreeChat zählt die geschätzten Kosten mit und stoppt beim Limit.
5. Ist der Schalter an, antwortet automatisch das **beste Modell deines Turbo-Anbieters**. Ein anderes Turbo-Modell wählst du im Modell-Menü unter dem Eingabefeld (Gruppe **„Turbo … – kostet Geld“**).
6. Im Eingabefeld erscheint außerdem der Knopf **„Turbo“** – damit schaltest du Turbo mit einem Klick an (grün) und wieder aus.

> **Wichtig:** Turbo wird **nie von selbst** eingeschaltet – nur, wenn du es anschaltest oder ein Turbo-Modell auswählst. Turbo aus (oder „Automatisch“ im Modell-Menü) = sofort wieder kostenlos. Setze zusätzlich **beim Anbieter selbst** ein Ausgabenlimit – maßgeblich ist immer dessen Abrechnung.

### Arbeitsmodus – FreeChat arbeitet selbstständig

Sobald **Turbo an** ist (bzw. ein Turbo-Modell ausgewählt ist), ist automatisch der **Arbeitsmodus** an (oben neben dem Modell steht dann „Arbeitsmodus“). Dann kann FreeChat – ähnlich wie Claude – größere Aufgaben **selbstständig in vielen Schritten** erledigen:

- Es zeigt zuerst einen **Plan als Abhakliste** und hakt Schritt für Schritt ab.
- Es prüft seine Ergebnisse selbst (z. B. ein Programm ausführen) und behebt Fehler.
- Es kann **Software portabel auf den Stick laden** (nach `FreeChat-Daten/werkzeuge`) – danach ist sie in Befehlen direkt nutzbar.
- **Gearbeitet wird nur auf dem Stick.** Einen Ordner auf dem PC darf FreeChat erst benutzen, wenn du ihn freigibst – für einen Chat (FreeChat fragt) oder dauerhaft unter *Einstellungen → Verhalten → Arbeitsmodus → Ordner freigeben*.
- Eine **feste Installation auf dem PC** (über winget) gibt es nur, wenn du sie ausdrücklich willst – jede wird einzeln und rot markiert abgefragt.
- Alle Freigaben bleiben wie gewohnt: Ohne dein OK passiert nichts.
- **Nur mit Turbo – Programmier-Werkzeuge** für größere Projekte: Code gezielt an einzelnen Stellen ändern (statt ganze Dateien neu zu schreiben), im Code suchen, große Dateien abschnittsweise lesen, lange Befehle bis 20 Minuten (z. B. `npm install` oder Builds) und **Node.js portabel** auf den Stick holen. Alle Zwischenspeicher (npm, Electron, pip …) landen dabei ebenfalls auf dem Stick. Damit könnte Claude in FreeChat sogar FreeChat selbst weiterentwickeln – den Quellcode findest du im Ordner `Quellcode` neben der FreeChat.exe (für die Arbeit daran den Ordner freigeben oder in „Meine Dateien“ kopieren).

Beispiel: *„Bau mir ein kleines Python-Programm, das alle Fotos in einem Ordner nach Aufnahmedatum umbenennt. Lade dir dafür ein portables Python auf den Stick, teste es mit ein paar Beispieldateien und erklär mir am Ende, wie ich es starte.“*

> **Kosten im Blick:** Im Arbeitsmodus braucht eine Aufgabe oft viele Schritte – mit Turbo kostet das entsprechend mehr. Das Monatslimit bremst rechtzeitig. Den Arbeitsmodus kannst du unter *Einstellungen → Verhalten* auch für die **kostenlosen** Modelle einschalten; die verlieren bei langen Aufgaben aber eher den Faden.

---

## 9. Eigene KI auf dem PC (Ollama / LM Studio)

Läuft auf deinem PC **Ollama** oder **LM Studio**, kann FreeChat das als „Notnagel“ nutzen – ganz ohne Internet.

- Einstellungen → **Schlüssel** → ganz unten **„Lokal / eigener Endpunkt“**: Haken setzen, Adresse prüfen (Ollama: `http://localhost:11434/v1`, LM Studio: `http://localhost:1234/v1`) und testen.
- Lokale Modelle kommen erst dran, wenn kein Online-Modell verfügbar ist. Du kannst sie aber auch fest auswählen.
- **„Speichern & testen“** zeigt dir bei Ollama jedes Modell mit **✔ Werkzeuge** oder **✖ keine Werkzeuge**. Für Dateien, Befehle und MCP braucht das Modell Werkzeuge.
- **„Lokales Modell wie Turbo behandeln“:** Wählst du ein lokales Modell fest aus, bekommt es dieselben Rechte wie Turbo (Arbeitsmodus, Programmier-Werkzeuge, lange Aufgaben) – kostenlos. Die Freigaben bleiben.
- **Gedächtnis (Kontext):** FreeChat stellt Ollama auf 32.000 Tokens ein. Mehr braucht mehr Grafikspeicher.

### Getestete lokale Modelle

Diese Modelle wurden mit FreeChat getestet (Ollama, Arbeitsmodus mit Dateien, Befehlen, Plan und Selbsttest):

| Modell | Befehl in Ollama | Braucht | Eindruck |
|---|---|---|---|
| **Qwen3 14B** | `ollama pull qwen3:14b` | ca. 14 GB Grafikspeicher (passt komplett auf eine 16-GB-Karte) | Schnell, zuverlässige Werkzeug-Aufrufe, gut für kleine und mittlere Aufgaben |
| **Qwen4 35B-A3B** | `ollama pull qwen4:35b-a3b` | Ollama **0.40.21 oder neuer**, 16 GB Grafikspeicher **plus** mindestens 32 GB Arbeitsspeicher | Deutlich klüger: plant, testet selbst und behält bei Projekten mit mehreren Dateien den Überblick. Auf einer 16-GB-Karte rund 60 Tokens/s |

- **Hinweise zu Qwen4:** Das Modell liegt zum Teil im Arbeitsspeicher – das ist normal. Das erste Laden dauert, danach geht es zügig. Die Modelldatei sollte möglichst auf einer **SSD** liegen. Getestet wurde auf einer RTX 5070 Ti (16 GB) mit 64 GB Arbeitsspeicher.
- Kleinere Grafikkarte (8–12 GB)? Dann eher ein kleineres Modell mit Werkzeugen wählen, z. B. `qwen3:8b`.

### Nachtmodus – große Aufgaben ohne Rückfragen

Mit einem lokalen Modell kostet Rechenzeit nichts. Deshalb kann FreeChat größere Aufgaben auch **unbeaufsichtigt** erledigen, z. B. über Nacht.

1. Ein lokales Modell fest auswählen und „Lokales Modell wie Turbo behandeln“ einschalten.
2. Im Eingabefeld erscheint der Knopf **🌙 Nacht** – einschalten und die Aufgabe schreiben.
3. FreeChat arbeitet ohne Rückfragen und bis zu 300 Schritte. **Automatisch erlaubt:** Dateien und Befehle im Arbeitsordner auf dem Stick, Downloads auf den Stick. **Automatisch abgelehnt:** Programme öffnen, Software installieren, fremde Ordner, gefährliche Befehle, ESP32 flashen, MCP und Bildschirmsteuerung.
4. Der PC bleibt wach, solange FreeChat arbeitet. Gibt es eine Unterbrechung, macht FreeChat nach einer Minute selbst weiter (bis zu 5-mal).
5. Am Ende kommt eine Windows-Meldung und im Chat ein **Morgen-Bericht**: was fertig ist, was nicht geklappt hat und was du entscheiden musst. Darunter steht, welche Aktionen abgelehnt wurden.

> Den Nachtmodus gibt es nur für lokale Modelle – mit Turbo würde eine ganze Nacht schnell teuer.

### Aufträge per Datei (für Fortgeschrittene)

FreeChat kann einen Auftrag auch aus einer Textdatei starten – praktisch, wenn ein anderes Programm (oder eine andere KI) Arbeit an dein lokales Modell abgeben soll:

```
FreeChat.exe --auftrag "C:\Pfad\zu\auftrag.md"
```

- In der Datei steht einfach die Aufgabe. Optional in einer eigenen Zeile `MODELL: qwen4:35b-a3b`, sonst nimmt FreeChat das fest gewählte lokale Modell.
- Der Auftrag läuft im Nachtmodus. Daneben entstehen `auftrag.status.json` (läuft / fertig / fehler) und am Ende `auftrag.bericht.md` mit erstellten Dateien, abgelehnten Aktionen, Fehlern und der Abschlussantwort.
- Läuft FreeChat schon, übernimmt das offene Fenster den Auftrag.
- Mehrere Aufträge auf einmal: `FreeChat.exe --auftrag teil1.md teil2.md teil3.md` – sie laufen gleichzeitig.

### Mehrere PCs gleichzeitig (Rechnerverbund)

Hast du mehrere Rechner mit guter Grafikkarte, können sie **gleichzeitig** an einem Projekt arbeiten. Auf den anderen Rechnern läuft dafür **nur Ollama** – FreeChat und der Stick bleiben an deinem Haupt-PC, dort landen auch alle Dateien.

1. Auf jedem weiteren Rechner Ollama installieren, ein Modell laden (z. B. `ollama pull qwen4:35b-a3b`) und die Windows-Umgebungsvariable `OLLAMA_HOST` auf `0.0.0.0` setzen. Danach Ollama neu starten.
2. Die Adresse des Rechners nachsehen (FRITZ!Box: Heimnetz → Netzwerk), z. B. `192.168.178.30`.
3. In die Auftragsdatei eine Zeile schreiben: `RECHNER: 192.168.178.30` – dann „denkt“ dieser Rechner, ausgeführt wird alles auf deinem Haupt-PC. Ohne die Zeile arbeitet der eigene Rechner.
4. Jeder Auftrag bekommt am besten **seinen eigenen Teil** des Projekts (eigener Ordner, eigene Dateien), damit sich die Arbeiter nicht gegenseitig überschreiben. Die Teile zusammensetzen kann danach z. B. ein weiterer Auftrag – oder eine große KI wie Claude, die die Aufträge plant, verteilt und die Berichte prüft.

Beispiel für `teil2.md`:

```
RECHNER: 192.168.178.30
MODELL: qwen4:35b-a3b
Baue im Ordner "projekt/statistik" die Datei statistik.py mit den Funktionen ... und teste sie.
```

- Im Bericht steht, welcher Rechner den Auftrag erledigt hat. Ist der Rechner nicht erreichbar oder fehlt dort das Modell, steht das in der Statusdatei.
- Schwächere Rechner nehmen am besten ein kleineres Modell (z. B. `qwen3:14b`) und einfachere Teile wie Tests, Dokumentation oder Übersetzungen.

### Ollama auf einem anderen PC – auch von unterwegs

1. Auf dem PC mit Ollama die Windows-Umgebungsvariable `OLLAMA_HOST` auf `0.0.0.0` setzen und Ollama neu starten.
2. **Im selben Heimnetz:** In FreeChat als Adresse `http://<IP-des-PCs>:11434/v1` eintragen (die IP steht in der FRITZ!Box unter Heimnetz → Netzwerk).
3. **Von unterwegs (WireGuard, ohne Installation):** In der FRITZ!Box unter **Internet → Freigaben → VPN (WireGuard)** eine neue Verbindung „Einzelnes Gerät“ anlegen und die Datei speichern. In FreeChat unter „Von unterwegs: über WireGuard nach Hause“ die Datei einlesen, die Adresse des PCs eintragen (z. B. `192.168.178.26:11434`) und „Tunnel benutzen“ einschalten. FreeChat baut den Tunnel nur für Ollama auf – ohne Treiber und ohne Administratorrechte.
4. Der PC mit Ollama muss eingeschaltet sein. **Geht der Stick verloren:** die WireGuard-Verbindung in der FRITZ!Box löschen.

> **Wichtig:** Ollama nie per Portfreigabe direkt ins Internet stellen – es hat kein Passwort. Von außen immer nur über VPN.

---

## 10. Daten, Sicherung und Datenschutz

- **Alles liegt im Ordner `FreeChat-Daten`** neben der FreeChat.exe – nichts auf dem PC.
- **Speicherplatz:** unten links (Balken wird gelb/rot, wenn der Stick voll wird). Genaue Aufteilung: Einstellungen → Info.
- **Sicherung:** unten links auf **„Sichern“** klicken. Es entsteht eine ZIP-Datei mit Chats, Gedächtnis, Einstellungen und deinen Dateien – **ohne API-Schlüssel** und ohne die ESP32-Werkzeuge. Einspielen: Einstellungen → Info → **„Sicherung einspielen“** (es wird nichts überschrieben, nur ergänzt).
- **Die Schlüssel liegen unverschlüsselt auf dem Stick.** Verlierst du den Stick, die Schlüssel beim Anbieter löschen und neue anlegen.
- **Was geht ins Internet?** Deine Nachrichten (und Anhänge) gehen an den Anbieter, dessen Modell gerade antwortet. Bei kostenlosen Stufen dürfen Anbieter die Eingaben teils zur Verbesserung nutzen. **Keine Passwörter, Kontonummern oder sehr persönlichen Daten** in den Chat schreiben.
- **Bildschirmfotos** der Bildschirmsteuerung werden nicht gespeichert, sie gehen nur an das Modell.

---

## 11. Probleme lösen

| Problem | Lösung |
|---|---|
| **„Kein Modell hat geantwortet“** | Tageslimits erreicht oder Anbieter überlastet. Einen weiteren Anbieter-Schlüssel eintragen oder später nochmal versuchen. Google setzt die Limits um 9 Uhr morgens zurück. |
| **„Keine Verbindung zu den KI-Anbietern“** | Kein Internet – oder ein Firmen-/Schulnetz sperrt KI-Seiten. Zu Hause oder im Handy-Hotspot geht es dann meistens. |
| **Schlüssel-Test: „ungültig“ / 401** | Beim Kopieren ein Zeichen vergessen oder Leerzeichen dabei. Schlüssel beim Anbieter neu erstellen und nochmal einfügen. |
| **OpenRouter: „Datenschutz-Einstellung blockiert dieses Modell“** | Auf openrouter.ai unter **Settings → Privacy** die kostenlosen Modelle erlauben. |
| **NVIDIA: 403** | Startguthaben aufgebraucht oder Konto noch nicht bestätigt – FreeChat nimmt dann einfach die anderen Anbieter. |
| **Bilder werden nicht erkannt** | Es braucht ein Modell mit Bilderkennung – am besten einen **Google**-Schlüssel eintragen. |
| **Diktieren geht nicht** | Groq-Schlüssel eintragen. Unter Windows → Einstellungen → Datenschutz → **Mikrofon** den Zugriff für Desktop-Apps erlauben. |
| **Erinnerung kam nicht als Windows-Meldung** | Die Erinnerung erscheint immer auch im FreeChat-Fenster mit Ton. Windows-Benachrichtigungen ggf. unter *Einstellungen → System → Benachrichtigungen* erlauben. |
| **Mail-Entwurf öffnet sich nicht** | Es braucht ein Mailprogramm, das `.eml`-Dateien öffnet (z. B. Outlook). Die Datei liegt sonst unter *Meine Dateien → Mails*. |
| **Das Eingabefeld reagiert nicht** | Einmal ins FreeChat-Fenster klicken oder FreeChat neu starten. |
| **ESP32-Einrichtung: „Zu wenig Platz“** | Es müssen etwa 8 GB frei sein. Platz schaffen oder einen größeren Stick nehmen (empfohlen: mindestens 32 GB). |
| **FreeChat startet nicht** | Ist der Stick voll oder schreibgeschützt? FreeChat startet dann absichtlich nicht, damit nichts auf dem PC landet. |
| **Windows zeigt noch ein altes Symbol** | Windows merkt sich Symbole eine Weile. Nach einem Neustart ist es meist weg. |

---

**FreeChat** wurde erstellt von **ZeroCool** · Open Source (MIT-Lizenz) · kostenlos

Die genannten Anbieter, Limits und Seiten können sich ändern. Stand dieser Anleitung: Dezember 2026.
