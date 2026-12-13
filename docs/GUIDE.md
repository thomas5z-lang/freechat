# FreeChat – Beginner's Guide

FreeChat is a small AI chat that works **for free** with AI models from the internet and runs entirely **from the USB stick**. It helps with office tasks (letters, Word, Excel, PowerPoint, emails, appointments) and hobby projects (programs, circuit diagrams, ESP32).

> **An honest word up front:** The free models are good, but weaker than paid AI. They make mistakes more often and have daily limits. That's why FreeChat automatically switches to the next model when one can't do the job. Please always verify important information yourself.

![FreeChat after startup](bilder/start.jpg)

---

## Contents

1. [First start](#1-first-start)
2. [Getting keys – the most important part](#2-getting-keys--the-most-important-part)
3. [Entering keys in FreeChat](#3-entering-keys-in-freechat)
4. [Chatting – how it works](#4-chatting--how-it-works)
5. [What FreeChat can do](#5-what-freechat-can-do)
6. [Turning extensions on and off](#6-turning-extensions-on-and-off)
7. [Programming the ESP32](#7-programming-the-esp32)
8. [Turbo (optional, costs money)](#8-turbo-optional-costs-money)
9. [Your own AI on the PC (Ollama / LM Studio)](#9-your-own-ai-on-the-pc-ollama--lm-studio)
10. [Data, backup, and privacy](#10-data-backup-and-privacy)
11. [Solving problems](#11-solving-problems)

---

## 1. First start

> **Which stick?** A stick with **at least 32 GB** is recommended, ideally **USB 3** (blue socket or "3.0/3.1/3.2" on the packaging). FreeChat itself only needs around 80 MB – but the ESP32 tools take up about 6 GB, and your files, downloads, and backups add to that. With USB 3, FreeChat also starts noticeably faster.

1. Copy the **FreeChat** folder to the USB stick (or to the hard drive if you don't want to use a stick).
2. Double-click **FreeChat.exe**. There is no installation.
3. On the very first start, FreeChat creates the **FreeChat-Daten** folder next to it. Everything is stored there: chats, memory, settings, keys, and your files.

**Windows warning "Your PC was protected by Windows"?**
This can happen if FreeChat was downloaded from the internet, because the program is (not yet) signed. Click **"More info"** and then **"Run anyway"**. When started from the stick, the warning usually doesn't appear at all.

**Everything stays on the stick:** FreeChat doesn't save anything on the PC the stick is plugged into. If you pull the stick out, nothing is left behind. If the stick is write-protected or full, FreeChat deliberately doesn't start.

---

## 2. Getting keys – the most important part

FreeChat doesn't come with its own AI. It asks AI providers on the internet – and for that, every provider needs an **API key**. That's a kind of personal password for the interface. For all four providers below, the key is **free** and **no credit card** is needed.

> **Recommendation:** Get at least **Google** and **Groq**. FreeChat works very well with those alone. OpenRouter and NVIDIA are a bonus for more choice.

> **Keys are like passwords:** Don't pass them on, don't post them online. If one ever ends up in the wrong hands: delete it at the provider and create a new one – that takes a minute.

### 2.1 Google AI Studio (Gemini) – highly recommended

Good German answers, understands **images** (photos, screenshots) – important for "text from photo" and screen control.

1. Open **https://aistudio.google.com/apikey** and sign in with your **Google account** (e.g. the one from Gmail or YouTube).
2. The first time, accept the terms of use. You must be at least 18 years old.
3. Click **"Create API key"** (German: *Create API key*). If asked, select a project or let it create a new one.
4. The key appears – it starts with **`AIza…`** or **`AQ.…`**. Click **Copy**.

**Good to know:**
- The free tier has daily limits. They reset once a day – at midnight US West Coast time, which is **9 a.m. in Germany** (10 a.m. in summer).
- On the free tier, Google may use your input to improve its products. **Don't send confidential or very personal data** via Google.

### 2.2 Groq – very fast

Often responds in under a second. It is also needed for **dictation** (microphone button).

1. Open **https://console.groq.com** and register (with email, Google, or GitHub account).
2. Click **"API Keys"** in the menu on the left (or go directly to **https://console.groq.com/keys**).
3. Click **"Create API Key"**, enter a name (e.g. *FreeChat*), and confirm.
4. The key starts with **`gsk_`**. **Copy it immediately** – Groq only shows it this one time!

### 2.3 OpenRouter – many different models

One key for over 20 free models from various manufacturers.

1. Open **https://openrouter.ai** and register (*Sign in* at the top right).
2. Open **https://openrouter.ai/keys** and click **"Create Key"**. Enter a name (e.g. *FreeChat*); a credit limit is not required.
3. The key starts with **`sk-or-v1-`**. **Copy it immediately** – it is only shown once.
4. **Important:** Under **Settings → Privacy**, allow the use of the free models. Otherwise many *:free* models are blocked and FreeChat reports "Privacy setting at OpenRouter is blocking this model".

**Good to know:** Without credit, **50 requests per day** with free models are possible. Anyone who buys at least $10 of credit once gets 1,000 per day – but FreeChat doesn't need that.

### 2.4 NVIDIA – large open models

Access to very large models such as DeepSeek, Llama, Qwen, or Kimi.

1. Open **https://build.nvidia.com** and click **Login** (or **"Get API Key"** on any model).
2. Create a free **NVIDIA account** with your email. In the process, you automatically become a member of the free NVIDIA Developer Program.
3. If required: confirm the account (email and sometimes an SMS number).
4. Under **https://build.nvidia.com/settings/api-keys**, click **"Generate API Key"**.
5. The key starts with **`nvapi-`**. **Copy it immediately** – it is only shown once.

**Good to know:** NVIDIA works with starting credit (credits). Once it is used up, the provider reports an error and FreeChat automatically takes the others.

---

## 3. Entering keys in FreeChat

![Settings → Keys](bilder/keys.jpg)

1. Click **Settings** at the bottom left, tab **Keys**.
2. Paste the copied key at the matching provider (**Ctrl+V**).
3. Click **"Save & test"**. After a few seconds it says e.g. *"Working – 12 free models found"*.
4. Repeat this for each provider. Done!

**Even faster:** Have you collected your keys in a text, Word, or Excel file? Then choose **"Import keys from file…"**. FreeChat recognizes the keys by their prefix (`AIza…`, `AQ.…`, `gsk_…`, `sk-or-v1-…`, `nvapi-…`) and enters them itself.

**Check mark next to the provider:** If you remove the check mark, FreeChat no longer uses this provider – but the key stays saved.

---

## 4. Chatting – how it works

![A chat with a created letter](bilder/chat.jpg)

- **Type and press Enter.** With **Shift+Enter** you get a new line.
- **Model selection** below the input field: with **"Automatic"**, FreeChat picks the best free model itself and switches when there are limits or errors. You can also select a specific model.
- Under every response it says **which model** answered and **how long** it took. With **"Retry"** or **"Different model"** you have the response rewritten.
- **Tools** (check mark at the bottom): with this, FreeChat may create files, search the internet, calculate, etc. Without the check mark it only chats.
- **Attachments:** just drag files or images into the window, paste them with **Ctrl+V**, or select them via the **paperclip**. PDF, Word, Excel, text, code, and images are read.
- **Templates** (button next to the paperclip or **Ctrl+Space**): ready-made phrases for letters, cancellations, Excel, presentations … Parts in **[square brackets]** are placeholders – the first one is marked after inserting, so you can overwrite it directly.
- **Dictation** (microphone button): click, speak, click again – the text appears in the input field. Requires the free **Groq key**. The recording is sent to Groq for this.
- **Search chats:** the search field at the top left searches all chats, including the text inside them.
- **Pin chats:** hover over a chat with the mouse and click the **pushpin** (or right-click the chat) and choose a **color** – the chat stays at the top and gets a colored stripe. This way you can mark e.g. work red, hobby blue, and ESP32 green.
- **Memory:** say "**Remember** that my name is Max Mustermann" – FreeChat keeps that for all chats. With "**Forget** …" it is deleted. To view everything: Settings → Memory.

### Approvals – FreeChat always asks

Before FreeChat does something on your PC (run a command, open a program, control the screen), a card appears with three buttons:

- **Allow once** – only this one action
- **Allow for this chat** – don't ask about similar actions in this chat again
- **Decline** – FreeChat doesn't do it

Dangerous things (e.g. deleting files, changing system settings) are **always asked about individually**.

---

## 5. What FreeChat can do

Just ask in normal sentences. Examples:

| Area | Example sentence |
|---|---|
| Letter per DIN 5008 (the German standard for business letters) | "Write a cancellation for my mobile phone subscription with Max Mobil, effective at the earliest possible date." |
| Word | "Make me a Word document with a packing list for the vacation." |
| Edit Word | (drag file in) "Correct the spelling." → it creates a **copy** "… (edited)", the original stays |
| Excel | "Create a household budget with income, expenses, and totals – with a chart." |
| Edit Excel | (drag file in) "Add a column total price = quantity × price." |
| PowerPoint | "Make me 5 slides about solar power for beginners." |
| PDF | "Turn the Word file into a PDF." (faithful to the original with Microsoft Office installed) |
| Email | "Write an email to max@example.com about the appointment tomorrow and attach the letter." → opens as a **draft** in the mail program, **you have to send it yourself** |
| Appointment | "Make me an appointment with the dentist on Friday at 2 p.m., remind me 30 minutes before." → double-clicking the file enters it in Outlook/Google Calendar |
| Reminder | "Remind me about the tea in 20 minutes." (works as long as FreeChat is open) |
| Calculating | "What is 19% of €1,250?", "5 miles in km?", "Resistor for a red LED at 5 V?" – FreeChat calculates with real code instead of guessing |
| QR code | "Make a QR code for our guest Wi-Fi *Max-Gast* with password …" |
| Text from photo | (drag photo in) "Read the text and summarize it." – needs a model with image recognition (Google) |
| Internet | "What's new about …?" – FreeChat searches and names the sources |
| Programs | "Program me a little Python program that …" |
| Websites / tools | "Build me a small HTML page with a class schedule." – with a **Preview** button |
| Circuit diagram | "Draw a wiring diagram for an ESP32 weather station with BME280 and a parts list." |
| ESP32 | "Write a program that makes the LED blink, and upload it." → see chapter 7 |

**Where are my files?** Click **"My files"** at the bottom left. Under each created file there are also the buttons **Open** and **In folder**.

**Sender for letters:** Settings → **Sender**, fill it out once. Until then, "Max Mustermann" appears as a placeholder in the letter.

---

## 6. Turning extensions on and off

![Settings → Behavior → Extensions](bilder/ext.jpg)

Under **Settings → Behavior → Extensions**:

- **Office** (on): PowerPoint, editing Word/Excel, email drafts, appointments, charts, PDF, QR codes
- **Everyday** (on): reminders, calculator & converter, electronics formulas
- **Modding** (off): Minecraft Bedrock add-ons (`.mcaddon`, double-click imports them) and mods for Farming Simulator 25
- **Screen control – experiment** (off): FreeChat sees the screen and operates mouse and keyboard. Every action is asked about. **Emergency brake: Ctrl+Alt+Esc** or push the mouse into the **top left corner**. Needs a model with image recognition (Google). FreeChat never does passwords, purchases, or deletions while doing this.

> **Tip:** Only switch on what you need. The fewer tools there are, the more reliably the free models work.

Also there: **Appearance** (dark, light, or like Windows), the **accent color** (color palette or your own color – takes effect immediately), the **language** (German or English – the AI then answers in English too; this guide is currently only available in German), and edit your **templates**.

---

## 7. Programming the ESP32

FreeChat can write programs for the ESP32, compile them, and upload them directly.

1. **Set up once:** Settings → Behavior → ESP32 projects → **"Set up now"** (or just ask FreeChat to do it). This downloads around **1.6 GB** once and takes up about **6 GB** on the stick when unpacked – it takes 5–30 minutes depending on your internet. About **8 GB must be free**, otherwise FreeChat aborts beforehand with a message (display at the bottom left).
2. Plug in the ESP32 with a **data USB cable**. Charging-only cables don't work!
3. Say what you want – e.g. "Make the LED on pin 2 blink and upload it". FreeChat asks for approval before uploading.
4. With "Show me the output from the serial monitor" you see what the ESP32 reports.

**If the ESP32 isn't recognized?**
- Try a different cable (this is the most common cause).
- Older boards need a USB driver (**CP210x** or **CH340**) – the name is usually printed on the small chip next to the USB socket.
- ESP32-S3 / C3 (e.g. "Zero" boards): **hold down the BOOT button**, then plug in, then release.

---

## 8. Turbo (optional, costs money)

![Settings → Turbo](bilder/turbo.jpg)

For difficult tasks you can **optionally** use a paid model (e.g. from OpenAI, Claude, OpenRouter, DeepSeek, or Mistral). FreeChat remains completely free without Turbo.

1. Settings → **Turbo** → set the **switch** to **On**. It takes effect immediately, saving is not necessary.
2. Tap a **provider** at the top – the address is filled in automatically. Via **"Get key"** you go to the provider's page.
3. Paste the paid key and click **"Save provider & test"**.
4. Set a **monthly limit** in US dollars (saves itself). FreeChat keeps track of the estimated costs and stops at the limit.
5. When the switch is on, the **best model of your Turbo provider** answers automatically. You select a different Turbo model in the model menu below the input field (group **"Turbo … – costs money"**).
6. The **"Turbo"** button also appears in the input field – with it you switch Turbo on (green) with one click and off again.

> **Important:** Turbo is **never switched on by itself** – only if you switch it on or select a Turbo model. Turbo off (or "Automatic" in the model menu) = free again immediately. Additionally set a spending limit **at the provider itself** – their billing is always the authoritative one.

### Work mode – FreeChat works independently

As soon as **Turbo is on** (or a Turbo model is selected), **work mode** is automatically on (next to the model it then says "work mode"). Then FreeChat can – similar to Claude – complete larger tasks **independently in many steps**:

- It first shows a **plan as a checklist** and checks off items step by step.
- It checks its own results (e.g. by running a program) and fixes errors.
- It can **download software portably to the stick** (to `FreeChat-Daten/werkzeuge`) – afterwards it can be used directly in commands.
- **Work happens only on the stick.** FreeChat may only use a folder on the PC if you release it – for one chat (FreeChat asks) or permanently under *Settings → Behavior → Work mode → Release folder*.
- A **permanent installation on the PC** (via winget) only happens if you explicitly want it – each one is asked about individually and marked in red.
- All approvals stay as usual: nothing happens without your OK.
- **Turbo only – programming tools** for larger projects: change code at specific spots (instead of rewriting whole files), search in code, read large files in sections, run long commands up to 20 minutes (e.g. `npm install` or builds), and get **Node.js portably** onto the stick. All caches (npm, Electron, pip …) also end up on the stick. With this, Claude in FreeChat could even further develop FreeChat itself – you'll find the source code in the `Quellcode` folder next to FreeChat.exe (release the folder or copy it to "My files" to work on it).

Example: *"Build me a small Python program that renames all photos in a folder by the date they were taken. Download a portable Python to the stick for it, test it with a few sample files, and explain to me at the end how I start it."*

> **Keeping costs in view:** In work mode a task often needs many steps – with Turbo that costs correspondingly more. The monthly limit brakes it in time. You can also enable work mode under *Settings → Behavior* for the **free** models; but they tend to lose the thread on long tasks.

---

## 9. Your own AI on the PC (Ollama / LM Studio)

If **Ollama** or **LM Studio** is running on your PC, FreeChat can use it as a "fallback" – completely without internet.

- Settings → **Keys** → at the very bottom **"Local / own endpoint"**: enable the check mark, verify the address (Ollama: `http://localhost:11434/v1`, LM Studio: `http://localhost:1234/v1`) and test.
- Local models only come into play when no online model is available. But you can also select them explicitly.
- **"Save & test"** shows you every model with **✔ tools** or **✖ no tools** for Ollama. For files, commands, and MCP the model needs tools.
- **"Treat local model like Turbo":** If you select a local model explicitly, it gets the same rights as Turbo (work mode, programming tools, long tasks) – for free. The approvals remain.
- **Memory (context):** FreeChat sets Ollama to 32,000 tokens. More needs more graphics memory.

### Tested local models

These models were tested with FreeChat (Ollama, work mode with files, commands, plan, and self-test):

| Model | Command in Ollama | Needs | Impression |
|---|---|---|---|
| **Qwen3 14B** | `ollama pull qwen3:14b` | approx. 14 GB graphics memory (fits completely on a 16 GB card) | Fast, reliable tool calls, good for small and medium tasks |
| **Qwen4 35B-A3B** | `ollama pull qwen4:35b-a3b` | Ollama **0.40.21 or newer**, 16 GB graphics memory **plus** at least 32 GB RAM | Clearly smarter: plans, tests on its own, and keeps an overview of projects with multiple files. Around 60 tokens/s on a 16 GB card |

- **Notes on Qwen4:** Part of the model lives in RAM – that is normal. The first load takes a while, then it's quick. The model file should ideally be on an **SSD**. Tested on an RTX 5070 Ti (16 GB) with 64 GB RAM.
- Smaller graphics card (8–12 GB)? Then rather choose a smaller model with tools, e.g. `qwen3:8b`.

### Night mode – large tasks without asking

With a local model, computing time costs nothing. That's why FreeChat can also complete larger tasks **unattended**, e.g. overnight.

1. Select a local model explicitly and enable "Treat local model like Turbo".
2. The **🌙 Night** button appears in the input field – switch it on and write the task.
3. FreeChat works without asking and for up to 300 steps. **Automatically allowed:** files and commands in the working folder on the stick, downloads to the stick. **Automatically declined:** opening programs, installing software, foreign folders, dangerous commands, flashing the ESP32, MCP, and screen control.
4. The PC stays awake as long as FreeChat works. If there is an interruption, FreeChat continues on its own after a minute (up to 5 times).
5. At the end a Windows message appears and a **morning report** in the chat: what is done, what didn't work, and what you have to decide. Below it lists which actions were declined.

> Night mode only exists for local models – with Turbo a whole night would quickly get expensive.

### Tasks from a file (for advanced users)

FreeChat can also start a task from a text file – practical if another program (or another AI) should hand work over to your local model:

```
FreeChat.exe --auftrag "C:\Path\to\auftrag.md"
```

- The file simply contains the task. Optionally on its own line `MODELL: qwen4:35b-a3b`, otherwise FreeChat takes the explicitly selected local model.
- The task runs in night mode. Next to it, `auftrag.status.json` (running / done / error) is created, and at the end `auftrag.bericht.md` with created files, declined actions, errors, and the final answer.
- If FreeChat is already running, the open window takes over the task.
- Several tasks at once: `FreeChat.exe --auftrag part1.md part2.md part3.md` – they run at the same time.

### Several PCs at the same time (computer network)

If you have several computers with a good graphics card, they can work on one project **at the same time**. The other computers **only run Ollama** – FreeChat and the USB stick stay on your main PC, and that is where all files end up.

1. On every additional computer, install Ollama, download a model (e.g. `ollama pull qwen4:35b-a3b`) and set the Windows environment variable `OLLAMA_HOST` to `0.0.0.0`. Then restart Ollama.
2. Look up the computer's address (FRITZ!Box: Home Network → Network), e.g. `192.168.178.30`.
3. Add a line to the task file: `RECHNER: 192.168.178.30` – that computer then does the "thinking", while everything is carried out on your main PC. Without this line, your own computer does the work.
4. Ideally, give each task **its own part** of the project (own folder, own files) so the workers don't overwrite each other. Another task can then put the parts together – or a large AI like Claude that plans the tasks, hands them out and checks the reports.

Example for `part2.md`:

```
RECHNER: 192.168.178.30
MODELL: qwen4:35b-a3b
In the folder "project/statistics", build the file statistics.py with the functions ... and test it.
```

- The report shows which computer did the task. If the computer can't be reached or the model is missing there, the status file says so.
- Weaker computers should use a smaller model (e.g. `qwen3:14b`) and simpler parts such as tests, documentation or translations.

### Ollama on another PC – also on the go

1. On the PC with Ollama, set the Windows environment variable `OLLAMA_HOST` to `0.0.0.0` and restart Ollama.
2. **In the same home network:** enter `http://<IP-of-the-PC>:11434/v1` as the address in FreeChat (the IP is shown in the FRITZ!Box under Home Network → Network).
3. **On the go (WireGuard, without installation):** in the FRITZ!Box under **Internet → Permit Access → VPN (WireGuard)**, create a new "Single device" connection and save the file. In FreeChat under "On the go: WireGuard to home", import the file, enter the PC's address (e.g. `192.168.178.26:11434`), and enable "Use tunnel". FreeChat builds the tunnel only for Ollama – without drivers and without administrator rights.
4. The PC with Ollama must be switched on. **If the stick is lost:** delete the WireGuard connection in the FRITZ!Box.

> **Important:** never expose Ollama directly to the internet via port forwarding – it has no password. From outside, always only via VPN.

---

## 10. Data, backup, and privacy

- **Everything is in the `FreeChat-Daten` folder** next to FreeChat.exe – nothing on the PC.
- **Storage space:** at the bottom left (the bar turns yellow/red when the stick fills up). Exact breakdown: Settings → About.
- **Backup:** click **"Backup"** at the bottom left. It creates a ZIP file with chats, memory, settings, and your files – **without API keys** and without the ESP32 tools. Restoring: Settings → About → **"Restore backup"** (nothing is overwritten, only added).
- **The keys are stored unencrypted on the stick.** If you lose the stick, delete the keys at the provider and create new ones.
- **What goes to the internet?** Your messages (and attachments) go to the provider whose model is currently answering. On free tiers, providers may partly use the inputs for improvement. **Don't write passwords, account numbers, or very personal data** in the chat.
- **Screen photos** from screen control are not stored, they only go to the model.

---

## 11. Solving problems

| Problem | Solution |
|---|---|
| **"No model answered"** | Daily limits reached or provider overloaded. Enter another provider's key or try again later. Google resets the limits at 9 a.m. German time (midnight US West Coast time). |
| **"No connection to the AI providers"** | No internet – or a company/school network blocks AI sites. At home or on the phone's hotspot it usually works then. |
| Key test: "invalid" / 401 | Forgot a character while copying or included a space. Recreate the key at the provider and paste it again. |
| **OpenRouter: "Privacy setting is blocking this model"** | On openrouter.ai under **Settings → Privacy**, allow the free models. |
| **NVIDIA: 403** | Starting credit used up or account not yet confirmed – FreeChat then simply takes the other providers. |
| **Images are not recognized** | It needs a model with image recognition – best enter a **Google** key. |
| **Dictation doesn't work** | Enter a Groq key. Under Windows → Settings → Privacy → **Microphone**, allow access for desktop apps. |
| **Reminder didn't appear as a Windows message** | The reminder always also appears in the FreeChat window with a sound. Allow Windows notifications if needed under *Settings → System → Notifications*. |
| **Email draft doesn't open** | It needs a mail program that opens `.eml` files (e.g. Outlook). Otherwise the file is under *My files → Mails*. |
| **The input field doesn't respond** | Click into the FreeChat window once or restart FreeChat. |
| **ESP32 setup: "Not enough space"** | About 8 GB must be free. Free up space or use a larger stick (recommended: at least 32 GB). |
| **FreeChat doesn't start** | Is the stick full or write-protected? FreeChat then deliberately doesn't start, so nothing ends up on the PC. |
| **Windows still shows an old icon** | Windows remembers icons for a while. After a restart it's usually gone. |

---

**FreeChat** was created by **ZeroCool** · Open source (MIT license) · free

The providers, limits, and pages mentioned can change. As of this guide: December 2026.
