import { execFile } from 'child_process';
import { promisify } from 'util';
import { appendAuditLog, loadPolicy } from './storage.ts';
import { resolveTargetPath } from './policy.ts';

const execFileAsync = promisify(execFile);

export interface CliRunResult {
  command: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

function parseCommandLine(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

export async function executeCliCommandSafe(
  rawCommand: string,
  cwdInput: string | undefined,
  actor: 'user' | 'agent'
): Promise<CliRunResult> {
  const policy = loadPolicy();
  const trimmed = (rawCommand || '').trim();
  if (!trimmed) {
    throw new Error('Comando CLI vazio.');
  }

  // Block shell metacharacters to prevent command chaining / injection
  if (/[;&|`$><\n\r]/.test(trimmed)) {
    const reason = 'Operadores de encadeamento ou redirecionamento de shell (;|&$`><) são bloqueados por segurança.';
    appendAuditLog({
      actor,
      action: 'run_cli',
      target: trimmed,
      status: 'denied',
      detail: reason,
    });
    throw new Error(reason);
  }

  const tokens = parseCommandLine(trimmed);
  if (tokens.length === 0) {
    throw new Error('Comando inválido.');
  }

  const bin = tokens[0];
  const args = tokens.slice(1);
  const binLower = bin.toLowerCase();

  // Policy mode checks
  const isBlocked = policy.limits.cliBlocklist.some(
    (b) => b.trim().toLowerCase() === binLower
  );
  if (isBlocked) {
    const reason = `Comando "${bin}" está na lista de bloqueio nas Configurações.`;
    appendAuditLog({
      actor,
      action: 'run_cli',
      target: trimmed,
      status: 'denied',
      detail: reason,
    });
    throw new Error(reason);
  }

  if (policy.limits.cliMode === 'allowlist') {
    const isAllowed = policy.limits.cliAllowlist.some(
      (a) => a.trim().toLowerCase() === binLower
    );
    if (!isAllowed) {
      const reason = `Modo allowlist ativo: comando "${bin}" não está na lista permitida.`;
      appendAuditLog({
        actor,
        action: 'run_cli',
        target: trimmed,
        status: 'denied',
        detail: reason,
      });
      throw new Error(reason);
    }
  }

  const cwdCheck = resolveTargetPath(cwdInput || '.', policy);
  if (!cwdCheck.ok) {
    throw new Error(cwdCheck.reason || 'Diretório de execução não permitido.');
  }

  const start = Date.now();
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd: cwdCheck.resolvedPath,
      timeout: policy.limits.cliTimeoutMs,
      maxBuffer: 512 * 1024,
      shell: false,
      windowsHide: true,
    });

    const durationMs = Date.now() - start;
    appendAuditLog({
      actor,
      action: 'run_cli',
      target: trimmed,
      status: 'allowed',
      detail: `Executado em ${durationMs}ms (exit 0)`,
    });

    return {
      command: trimmed,
      cwd: cwdCheck.resolvedPath,
      exitCode: 0,
      stdout: stdout || '',
      stderr: stderr || '',
      durationMs,
    };
  } catch (err: unknown) {
    const durationMs = Date.now() - start;
    const execErr = err as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    const exitCode = typeof execErr.code === 'number' ? execErr.code : 1;
    const stderr = execErr.stderr || execErr.message || 'Erro ao executar comando.';

    appendAuditLog({
      actor,
      action: 'run_cli',
      target: trimmed,
      status: 'error',
      detail: `Finalizado com código ${exitCode} (${durationMs}ms)`,
    });

    return {
      command: trimmed,
      cwd: cwdCheck.resolvedPath,
      exitCode,
      stdout: execErr.stdout || '',
      stderr,
      durationMs,
    };
  }
}
