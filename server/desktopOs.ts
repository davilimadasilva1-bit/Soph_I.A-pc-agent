import os from 'os';
import fs from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { appendAuditLog, DEFAULT_WORKSPACE_ROOT, loadPolicy } from './storage.ts';
import { resolveTargetPath } from './policy.ts';

const execFileAsync = promisify(execFile);

export function getDesktopSystemInfo() {
  const home = os.homedir();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const cpus = os.cpus();

  return {
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    username: os.userInfo().username,
    cpuModel: cpus[0]?.model || 'unknown',
    cpuCores: cpus.length,
    totalRamGb: Number((totalMem / 1024 ** 3).toFixed(2)),
    freeRamGb: Number((freeMem / 1024 ** 3).toFixed(2)),
    uptimeMinutes: Math.round(os.uptime() / 60),
    folders: {
      home,
      desktop: path.join(home, 'Desktop'),
      documents: path.join(home, 'Documents'),
      downloads: path.join(home, 'Downloads'),
      workspace: DEFAULT_WORKSPACE_ROOT,
    },
  };
}

export async function listDesktopProcesses(filter?: string, limit = 20) {
  const cap = Math.max(1, Math.min(40, Math.floor(limit || 20)));
  const q = (filter || '').trim().toLowerCase();

  if (process.platform === 'win32') {
    const psCmd =
      'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 80 ProcessName, Id, @{N="MemMb";E={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psCmd],
      { timeout: 8000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout.trim() || '[]') as Array<{
      ProcessName: string;
      Id: number;
      MemMb: number;
    }>;
    const list = (Array.isArray(parsed) ? parsed : [parsed]).filter((p) =>
      q ? String(p.ProcessName || '').toLowerCase().includes(q) : true
    );
    return {
      totalMatched: list.length,
      processes: list.slice(0, cap).map((p) => ({
        name: p.ProcessName,
        pid: p.Id,
        memMb: p.MemMb,
      })),
    };
  }

  const { stdout } = await execFileAsync(
    'ps',
    ['-eo', 'pid,comm,%mem,rss', '--sort=-rss'],
    { timeout: 6000 }
  );
  const lines = stdout.trim().split(/\r?\n/).slice(1);
  const items = lines
    .map((line) => {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)/);
      if (!m) return null;
      return {
        pid: Number(m[1]),
        name: m[2],
        memPercent: Number(m[3]),
        memMb: Number((Number(m[4]) / 1024).toFixed(1)),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .filter((item) => (q ? item.name.toLowerCase().includes(q) : true));

  return {
    totalMatched: items.length,
    processes: items.slice(0, cap),
  };
}

export async function desktopClipboard(
  action: 'read' | 'write',
  text?: string,
  actor: 'user' | 'agent' = 'agent'
): Promise<{ ok: boolean; action: string; text?: string; detail?: string }> {
  if (action === 'write') {
    const content = String(text ?? '');
    if (process.platform === 'win32') {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', '$input | Set-Clipboard'],
          { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] }
        );
        let errOut = '';
        child.stderr.on('data', (d) => {
          errOut += d.toString();
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(errOut || `Set-Clipboard falhou (código ${code})`));
        });
        child.stdin.write(content);
        child.stdin.end();
      });
      appendAuditLog({
        actor,
        action: 'desktop_clipboard_write',
        target: `${content.length} caracteres`,
        status: 'allowed',
        detail: 'Texto copiado para a área de transferência do Windows',
      });
      return { ok: true, action: 'write', detail: `${content.length} caracteres copiados.` };
    }

    // Linux fallback (wl-copy or xclip)
    const candidates: Array<[string, string[]]> = [
      ['wl-copy', []],
      ['xclip', ['-selection', 'clipboard']],
      ['xsel', ['--clipboard', '--input']],
    ];
    for (const [cmd, cmdArgs] of candidates) {
      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(cmd, cmdArgs, { stdio: ['pipe', 'ignore', 'ignore'] });
          child.on('error', reject);
          child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('exit ' + code))));
          child.stdin.write(content);
          child.stdin.end();
        });
        return { ok: true, action: 'write', detail: `${content.length} caracteres copiados.` };
      } catch {
        // try next
      }
    }
    throw new Error('Área de transferência indisponível neste ambiente Linux headless.');
  }

  // Read clipboard
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'],
      { timeout: 6000, windowsHide: true }
    );
    const clip = stdout.slice(0, 4000);
    return { ok: true, action: 'read', text: clip };
  }

  for (const [cmd, cmdArgs] of [
    ['wl-paste', []],
    ['xclip', ['-o', '-selection', 'clipboard']],
    ['xsel', ['--clipboard', '--output']],
  ] as Array<[string, string[]]>) {
    try {
      const { stdout } = await execFileAsync(cmd, cmdArgs, { timeout: 4000 });
      return { ok: true, action: 'read', text: stdout.slice(0, 4000) };
    } catch {
      // next
    }
  }
  throw new Error('Área de transferência indisponível neste ambiente.');
}

export async function openDesktopTarget(
  target: string,
  actor: 'user' | 'agent' = 'agent'
): Promise<{ ok: boolean; target: string; type: 'url' | 'path' }> {
  const clean = (target || '').trim();
  if (!clean) {
    throw new Error('Informe um caminho ou URL para abrir.');
  }

  if (/^https?:\/\//i.test(clean)) {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Apenas URLs http:// ou https:// são permitidas.');
    }
    if (process.platform === 'win32') {
      await execFileAsync('cmd.exe', ['/c', 'start', '', parsed.toString()], {
        timeout: 6000,
        windowsHide: true,
      });
    } else if (process.platform === 'darwin') {
      await execFileAsync('open', [parsed.toString()], { timeout: 6000 });
    } else {
      await execFileAsync('xdg-open', [parsed.toString()], { timeout: 6000 });
    }
    appendAuditLog({
      actor,
      action: 'desktop_open_url',
      target: parsed.toString(),
      status: 'allowed',
      detail: 'URL aberta no navegador padrão',
    });
    return { ok: true, target: parsed.toString(), type: 'url' };
  }

  const policy = loadPolicy();
  const check = resolveTargetPath(clean, policy);
  if (!check.ok) {
    throw new Error(check.reason || 'Caminho não permitido pelas Configurações.');
  }
  if (!fs.existsSync(check.resolvedPath)) {
    throw new Error(`Arquivo ou pasta não encontrado: ${check.resolvedPath}`);
  }

  if (process.platform === 'win32') {
    await execFileAsync('explorer.exe', [check.resolvedPath], {
      timeout: 6000,
      windowsHide: true,
    });
  } else if (process.platform === 'darwin') {
    await execFileAsync('open', [check.resolvedPath], { timeout: 6000 });
  } else {
    await execFileAsync('xdg-open', [check.resolvedPath], { timeout: 6000 });
  }

  appendAuditLog({
    actor,
    action: 'desktop_open_path',
    target: check.resolvedPath,
    status: 'allowed',
    detail: 'Caminho aberto no gerenciador/aplicativo padrão',
  });
  return { ok: true, target: check.resolvedPath, type: 'path' };
}

export async function controlDesktopWindows(
  action: 'list_windows' | 'focus_window' | 'notify',
  titleOrFilter?: string,
  message?: string,
  actor: 'user' | 'agent' = 'agent'
): Promise<unknown> {
  if (action === 'list_windows') {
    if (process.platform === 'win32') {
      const psCmd =
        'Get-Process | Where-Object {$_.MainWindowTitle -ne ""} | Select-Object Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress';
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        { timeout: 8000, windowsHide: true }
      );
      const parsed = JSON.parse(stdout.trim() || '[]') as Array<{
        Id: number;
        ProcessName: string;
        MainWindowTitle: string;
      }>;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const q = (titleOrFilter || '').trim().toLowerCase();
      const filtered = list.filter((w) =>
        q
          ? String(w.MainWindowTitle).toLowerCase().includes(q) ||
            String(w.ProcessName).toLowerCase().includes(q)
          : true
      );
      return {
        total: filtered.length,
        windows: filtered.slice(0, 30).map((w) => ({
          pid: w.Id,
          app: w.ProcessName,
          title: w.MainWindowTitle,
        })),
      };
    }
    return {
      total: 0,
      windows: [],
      note: 'Listagem nativa de janelas disponível diretamente no Windows 10/11.',
    };
  }

  if (action === 'focus_window') {
    const targetTitle = (titleOrFilter || '').trim();
    if (!targetTitle) {
      throw new Error('Informe parte do título ou nome do aplicativo para focar.');
    }
    if (process.platform !== 'win32') {
      throw new Error('Foco nativo de janela requer Windows 10/11.');
    }
    const psCmd = [
      '$t = $env:SOPHIA_WIN_TITLE;',
      '$p = Get-Process | Where-Object { $_.MainWindowTitle -and ($_.MainWindowTitle -like "*$t*" -or $_.ProcessName -like "*$t*") } | Select-Object -First 1;',
      'if (-not $p) { throw "Janela não encontrada." };',
      '$wshell = New-Object -ComObject WScript.Shell;',
      '[void]$wshell.AppActivate($p.Id);',
      'Write-Output $p.MainWindowTitle',
    ].join(' ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psCmd],
      {
        timeout: 8000,
        windowsHide: true,
        env: { ...process.env, SOPHIA_WIN_TITLE: targetTitle },
      }
    );
    appendAuditLog({
      actor,
      action: 'desktop_focus_window',
      target: stdout.trim() || targetTitle,
      status: 'allowed',
      detail: 'Janela trazida para o primeiro plano',
    });
    return { ok: true, focusedTitle: stdout.trim() || targetTitle };
  }

  // notify
  const nTitle = (titleOrFilter || 'soph_I.A').trim().slice(0, 120);
  const nMsg = (message || 'Notificação concluída.').trim().slice(0, 280);

  if (process.platform === 'win32') {
    const psCmd = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$n = New-Object System.Windows.Forms.NotifyIcon;',
      '$n.Icon = [System.Drawing.SystemIcons]::Information;',
      '$n.BalloonTipTitle = $env:SOPHIA_NOTIFY_TITLE;',
      '$n.BalloonTipText = $env:SOPHIA_NOTIFY_MSG;',
      '$n.Visible = $true;',
      '$n.ShowBalloonTip(4000);',
      'Start-Sleep -Milliseconds 500;',
      '$n.Dispose()',
    ].join(' ');
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, SOPHIA_NOTIFY_TITLE: nTitle, SOPHIA_NOTIFY_MSG: nMsg },
    });
  } else {
    try {
      await execFileAsync('notify-send', [nTitle, nMsg], { timeout: 4000 });
    } catch {
      // headless fallback
    }
  }

  appendAuditLog({
    actor,
    action: 'desktop_notify',
    target: nTitle,
    status: 'allowed',
    detail: nMsg,
  });
  return { ok: true, title: nTitle, message: nMsg };
}
