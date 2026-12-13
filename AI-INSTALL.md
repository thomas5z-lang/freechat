# FreeChat einrichten – Anleitung für KI-Assistenten

Diese Datei richtet sich an KI-Assistenten (z. B. Claude), die FreeChat für einen Nutzer einrichten sollen. Halte dich an die Schritte und frage den Nutzer, wo nötig.

## 1. Speicherort klären

Frage den Nutzer, wo FreeChat liegen soll. Empfehlung: ein eigener Ordner auf einem USB-Stick, z. B. `E:\FreeChat`. FreeChat speichert alle Daten im Unterordner `FreeChat-Daten` neben der `.exe` – der Ordner muss also beschreibbar sein.

## 2. Herunterladen

Lade die neueste `FreeChat.exe` aus den Releases herunter:
`https://github.com/thomas5z-lang/freechat/releases/latest`
und lege sie in den gewählten Ordner. Keine Installation nötig.

## 3. Starten

Starte `FreeChat.exe`. Meldet Windows SmartScreen „Unbekannter Herausgeber“, erkläre dem Nutzer: **Weitere Informationen → Trotzdem ausführen** (das Programm ist nur nicht kostenpflichtig signiert).

## 4. API-Schlüssel

FreeChat braucht mindestens einen kostenlosen Schlüssel. **Trage Schlüssel nie selbst ein und lies sie nicht vor** – der Nutzer erstellt sie selbst und fügt sie in FreeChat unter *Einstellungen → Schlüssel* ein (oder nutzt „Schlüssel aus Datei importieren“).

Erkläre die Anbieter bei Bedarf Schritt für Schritt:

- Google AI Studio: https://aistudio.google.com/apikey → „Create API key“ (Schlüssel beginnt mit `AQ.` oder `AIza`)
- Groq: https://console.groq.com/keys → „Create API Key“ (`gsk_`)
- OpenRouter: https://openrouter.ai/keys → „Create Key“ (`sk-or-v1-`); danach unter *Settings → Privacy* die kostenlosen Modelle erlauben
- NVIDIA: https://build.nvidia.com/settings/api-keys → „Generate API Key“ (`nvapi-`)

Nach dem Speichern zeigt FreeChat bei jedem Schlüssel „✔ Funktioniert – N Modelle gefunden“.

## 5. Prüfen

Bitte den Nutzer, eine Testfrage zu stellen, z. B. „Erstelle mir eine kleine Excel-Tabelle mit drei Zeilen“. Unter der Antwort steht das verwendete Modell, die Datei erscheint mit „Öffnen“-Knopf und liegt in `FreeChat-Daten\Dateien`.

## Fehlerbehebung

| Problem | Lösung |
|---|---|
| „Speichern nicht möglich“ beim Start | Ordner/Stick ist schreibgeschützt oder voll – anderen Ordner wählen |
| „Schlüssel ungültig“ | Schlüssel neu kopieren (ohne Leerzeichen) oder neu erstellen |
| OpenRouter-Modelle „durch Datenschutz-Einstellung blockiert“ | auf openrouter.ai unter *Settings → Privacy* kostenlose Modelle erlauben |
| „Kein Modell hat geantwortet“ | alle Tageslimits erreicht – weiteren Anbieter-Schlüssel eintragen oder später erneut versuchen; in *Einstellungen → Modelle* „Pausen aufheben“ |
