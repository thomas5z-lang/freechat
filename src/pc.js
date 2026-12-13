// PC-Steuerung: Befehle ausführen und Programme/Dateien/Adressen öffnen – nur nach Freigabe durch den Nutzer.
const { exec, spawn } = require('child_process');
const os = require('os');

const IS_WIN = process.platform === 'win32';

// Befehle, bei denen IMMER einzeln gefragt wird (auch wenn für den Chat erlaubt) und rot gewarnt wird.
const DANGER = [
  /\bformat(\.com)?\s+[a-z]:/i, /\bdiskpart\b/i, /\b(del|erase)\b[^|&]*\s\/[sq]/i, /\brd\b[^|&]*\s\/s/i, /\brmdir\b[^|&]*\s\/s/i,
  /remove-item\b[^|&]*-recurse/i, /\brm\s+-[a-z]*r[a-z]*f?\b/i, /\bshutdown\b/i, /\brestart-computer\b|\bstop-computer\b/i,
  /\breg(\.exe)?\s+(delete|add)\b/i, /set-itemproperty\b[^|&]*hk(lm|cu)/i, /\bbcdedit\b/i, /\bcipher\s+\/w/i,
  /\bnet\s+user\b/i, /\bicacls\b|\btakeown\b/i, /set-executionpolicy/i, /\bmkfs\b|\bdd\s+if=/i, /\bsudo\b/i,
  /invoke-webrequest[^|&]*\|\s*iex|iwr[^|&]*\|\s*iex|curl[^|&]*\|\s*(ba)?sh/i, /-encodedcommand/i,
  /\bclear-recyclebin\b/i, /\bvssadmin\b/i, /\bwmic\b[^|&]*delete/i
];
const isDangerous = cmd => DANGER.some(re => re.test(cmd));

function runCommand(command, { cwd, env, timeoutMs = 120000, maxChars = 12000, signal } = {}) {
  return new Promise(resolve => {
    const shellCmd = IS_WIN
      ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ' + command]]
      : [process.env.SHELL || '/bin/zsh', ['-lc', command]];
    const t0 = Date.now();
    const child = spawn(shellCmd[0], shellCmd[1], { cwd: cwd || os.homedir(), windowsHide: true, env: env || process.env });
    let out = '', err = '', killed = false;
    const add = (buf, which) => { const s = buf.toString('utf8'); if (which === 'out') { if (out.length < maxChars * 2) out += s; } else if (err.length < maxChars) err += s; };
    child.stdout.on('data', b => add(b, 'out'));
    child.stderr.on('data', b => add(b, 'err'));
    const kill = () => { killed = true; try { IS_WIN ? exec(`taskkill /pid ${child.pid} /T /F`) : child.kill('SIGKILL'); } catch {} };
    const timer = setTimeout(kill, timeoutMs);
    let stoppedByUser = false;
    const onAbort = () => { stoppedByUser = true; kill(); };
    if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, fehler: 'Konnte nicht gestartet werden: ' + e.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      const cut = s => (s.length > maxChars ? s.slice(0, maxChars) + '\n…(gekürzt)' : s).trim();
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve({ ok: !killed && code === 0, exitcode: code, ausgabe: cut(out), fehlerausgabe: cut(err) || undefined, dauer_s: +((Date.now() - t0) / 1000).toFixed(1), abgebrochen: stoppedByUser ? 'vom Nutzer gestoppt' : killed ? `Zeitlimit ${timeoutMs / 1000} s erreicht` : undefined });
    });
  });
}

// Öffnet ein Programm, eine Datei, einen Ordner oder eine Webadresse mit dem Standardprogramm.
function openTarget(target, args = []) {
  return new Promise(resolve => {
    const t = String(target || '').trim();
    if (!t) return resolve({ ok: false, fehler: 'Nichts angegeben' });
    let child;
    try {
      if (IS_WIN) child = spawn('cmd.exe', ['/c', 'start', '""', t, ...args], { windowsHide: true, detached: true, stdio: 'ignore' });
      else child = spawn('open', args.length ? ['-a', t, '--args', ...args] : [t], { detached: true, stdio: 'ignore' });
      child.on('error', e => resolve({ ok: false, fehler: e.message }));
      child.unref();
      setTimeout(() => resolve({ ok: true, gestartet: t }), 400);
    } catch (e) { resolve({ ok: false, fehler: e.message }); }
  });
}

function systemInfo() {
  return {
    system: IS_WIN ? 'Windows' : process.platform === 'darwin' ? 'macOS' : process.platform,
    version: os.release(), benutzerordner: os.homedir(), shell: IS_WIN ? 'PowerShell' : (process.env.SHELL || 'zsh'),
    cpu: (os.cpus()[0] || {}).model, ram_gb: Math.round(os.totalmem() / 1e9)
  };
}

module.exports = { runCommand, openTarget, isDangerous, systemInfo, IS_WIN };
