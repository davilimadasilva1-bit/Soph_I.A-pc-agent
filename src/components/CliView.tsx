import { useState, useRef, useEffect } from 'react';
import { Terminal, Play, Trash2 } from 'lucide-react';
import type { PermissionPolicy } from '../types';

interface CliEntry {
  id: string;
  command: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

interface CliViewProps {
  workspaceRoot: string;
  policy: PermissionPolicy;
  onWorkspaceMutated: () => void;
  onOpenSettings: () => void;
}

const QUICK_COMMANDS = ['ls -la', 'pwd', 'node -v', 'find . -maxdepth 2'];

export function CliView({
  workspaceRoot,
  policy,
  onWorkspaceMutated,
  onOpenSettings,
}: CliViewProps) {
  const [command, setCommand] = useState('');
  const [cwd, setCwd] = useState('.');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<CliEntry[]>([]);
  const [cmdIndex, setCmdIndex] = useState<number>(-1);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history]);

  async function runCommand(cmdText?: string) {
    const target = (cmdText ?? command).trim();
    if (!target || running) return;
    if (!cmdText) setCommand('');
    setCmdIndex(-1);
    setRunning(true);

    try {
      const res = await fetch('/api/cli/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: target, cwd }),
      });
      const data = await res.json();
      if (!res.ok) {
        setHistory((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            command: target,
            cwd: workspaceRoot,
            exitCode: 1,
            stdout: '',
            stderr: data.error || 'Comando bloqueado ou inválido.',
            durationMs: 0,
          },
        ]);
      } else {
        setHistory((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            command: data.command,
            cwd: data.cwd,
            exitCode: data.exitCode,
            stdout: data.stdout,
            stderr: data.stderr,
            durationMs: data.durationMs,
          },
        ]);
        onWorkspaceMutated();
      }
    } catch (err: unknown) {
      setHistory((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          command: target,
          cwd: workspaceRoot,
          exitCode: 1,
          stdout: '',
          stderr: err instanceof Error ? err.message : 'Erro de rede.',
          durationMs: 0,
        },
      ]);
    } finally {
      setRunning(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const nextIdx =
        cmdIndex === -1 ? history.length - 1 : Math.max(0, cmdIndex - 1);
      setCmdIndex(nextIdx);
      setCommand(history[nextIdx].command);
    } else if (e.key === 'ArrowDown' && cmdIndex !== -1) {
      e.preventDefault();
      if (cmdIndex >= history.length - 1) {
        setCmdIndex(-1);
        setCommand('');
      } else {
        const nextIdx = cmdIndex + 1;
        setCmdIndex(nextIdx);
        setCommand(history[nextIdx].command);
      }
    }
  }

  const cliPolicy = policy.capabilities.runCli;

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <Terminal className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <span className="font-medium text-slate-900 dark:text-slate-200">
            Terminal CLI
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Modo: {policy.limits.cliMode === 'allowlist' ? 'Lista permitida' : 'Lista de bloqueio'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Agente CLI:{' '}
            {cliPolicy === 'allow'
              ? 'Autônomo'
              : cliPolicy === 'ask'
                ? 'Confirmar'
                : 'Bloqueado'}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="ml-1 text-blue-600 hover:underline dark:text-blue-400"
          >
            Regras CLI
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => runCommand(q)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 font-mono text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {q}
            </button>
          ))}
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setHistory([])}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* Terminal viewport */}
      <div className="flex-1 overflow-y-auto bg-slate-950 p-6 font-mono text-xs text-slate-100">
        {history.length === 0 ? (
          <div className="space-y-2 text-slate-400">
            <p>Terminal soph_I.A pronto em {workspaceRoot}</p>
            <p>
              Comandos são executados diretamente sem encadeamento de shell. Comandos perigosos configurados na lista de bloqueio são barrados automaticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {history.map((item) => (
              <div key={item.id} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                  <div>
                    <span className="text-blue-400">{item.cwd}</span>{' '}
                    <span className="text-slate-500">$</span>{' '}
                    <span className="font-semibold text-white">{item.command}</span>
                  </div>
                  <div className="tabular-nums text-xs">
                    exit {item.exitCode} · {item.durationMs}ms
                  </div>
                </div>
                {item.stdout && (
                  <pre className="whitespace-pre-wrap break-words text-slate-200">
                    {item.stdout}
                  </pre>
                )}
                {item.stderr && (
                  <pre className="whitespace-pre-wrap break-words text-red-400">
                    {item.stderr}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input row */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCommand();
        }}
        className="flex flex-wrap items-center gap-3 border-t border-slate-800 bg-slate-900 px-6 py-3"
      >
        <input
          type="text"
          value={cwd}
          onChange={(e) => setCwd(e.target.value)}
          aria-label="Diretório de trabalho"
          title="Diretório de trabalho relativo ou absoluto autorizado"
          className="w-36 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-300 focus:border-blue-500 focus:outline-none"
        />
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Digite um comando (ex: ls -la, git status, node -v)..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={running || !command.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="h-3.5 w-3.5" />
          {running ? 'Executando...' : 'Executar'}
        </button>
      </form>
    </div>
  );
}
