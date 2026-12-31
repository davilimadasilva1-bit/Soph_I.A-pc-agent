import { useEffect, useRef, useState } from 'react';
import {
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldBan,
  Check,
  X,
  Wrench,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Trash2,
  Maximize2,
} from 'lucide-react';
import type { ChatMessage } from '../types';

interface SpecialistAgentPanelProps {
  variant: 'full' | 'dock';
  messages: ChatMessage[];
  input: string;
  onInputChange: (val: string) => void;
  loading: boolean;
  activityLabel: string;
  stepWarning: string | null;
  resolvingId: string | null;
  anyApiReady: boolean;
  listening: boolean;
  voiceError: string | null;
  speakReplies: boolean;
  onToggleSpeak: () => void;
  onToggleMic: () => void;
  onSend: (overrideText?: string) => void;
  onApproval: (messageId: string, actionId: string, decision: 'approve' | 'deny') => void;
  onClearMessages: () => void;
  onExpandToChat?: () => void;
  showPermissions?: boolean;
}

export function SpecialistAgentPanel({
  variant,
  messages,
  input,
  onInputChange,
  loading,
  activityLabel,
  stepWarning,
  resolvingId,
  anyApiReady,
  listening,
  voiceError,
  speakReplies,
  onToggleSpeak,
  onToggleMic,
  onSend,
  onApproval,
  onClearMessages,
  onExpandToChat,
  showPermissions = false,
}: SpecialistAgentPanelProps) {
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const isDock = variant === 'dock';

  if (isDock && !dockExpanded) {
    return (
      <div className="flex h-10 shrink-0 items-center justify-end gap-1.5 border-t border-white/15 bg-[#141923] px-4 text-slate-100">
        {onExpandToChat && (
          <button
            type="button"
            onClick={onExpandToChat}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Chat</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setDockExpanded(true)}
          title="Expandir"
          aria-label="Expandir"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-200 transition-colors hover:bg-white/10"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        isDock
          ? `flex ${messages.length > 0 || loading || stepWarning ? 'h-[260px]' : 'h-auto'} shrink-0 flex-col border-t border-white/15 bg-[#0F1520] text-slate-100`
          : 'flex min-h-0 flex-1 flex-col bg-slate-50 dark:bg-[#0B0F17]'
      }
    >
      {/* Optional permissions panel (toggled by header button in Modo Chat) */}
      {!isDock && showPermissions && (
        <div className="shrink-0 border-b border-slate-200 bg-white px-6 py-3 dark:border-slate-800 dark:bg-[#0F1520]">
          <div className="mx-auto grid max-w-4xl gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Permitido</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-200/90">
                Navegador (URLs, leitura de páginas, downloads, MCP Playwright) e arquivos do PC (listar, buscar, ler, criar/editar e lixeira segura).
              </p>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-xs dark:border-red-900/60 dark:bg-red-950/30">
              <div className="flex items-center gap-1.5 font-semibold text-red-800 dark:text-red-300">
                <ShieldBan className="h-3.5 w-3.5 shrink-0" />
                <span>Bloqueado</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-red-700 dark:text-red-200/90">
                CLI/shell, executáveis/scripts, processos, informações de sistema, clipboard e controle arbitrário de janelas.
              </p>
            </div>
          </div>
        </div>
      )}

      {!anyApiReady && (
        <div
          className={
            isDock
              ? 'shrink-0 border-b border-amber-900/50 bg-amber-950/40 px-4 py-1.5 text-[11px] text-amber-200'
              : 'shrink-0 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200'
          }
        >
          Nenhuma chave real ativa detectada. Configure sua chave na aba Chaves de API.
        </div>
      )}

      {/* Message stream (only occupies space in dock when there are messages) */}
      {(!isDock || messages.length > 0 || loading || stepWarning) && (
        <div
          className={
            isDock
              ? 'min-h-0 flex-1 overflow-y-auto px-4 py-2.5'
              : 'min-h-0 flex-1 overflow-y-auto px-6 py-6'
          }
        >
          <div className={isDock ? 'mx-auto max-w-5xl space-y-2.5' : 'mx-auto max-w-4xl space-y-5'}>
            {messages.map((msg) => {
              const hasTraces = Boolean(msg.traces && msg.traces.length > 0);
              const isTraceOpen = expandedTraces[msg.id] ?? !isDock;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  {!isDock && (
                    <div className="mb-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {msg.role === 'user' ? 'Você' : 'soph_I.A'}
                      </span>
                      {msg.model && (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          {msg.model}
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    className={
                      isDock
                        ? `max-w-[88%] rounded-lg border px-3 py-1.5 text-xs leading-relaxed ${
                            msg.role === 'user'
                              ? 'border-blue-500/40 bg-blue-600 text-white'
                              : msg.error
                                ? 'border-red-900/60 bg-red-950/40 text-red-200'
                                : 'border-white/10 bg-[#182030] text-slate-100'
                          }`
                        : `max-w-[85%] rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
                            msg.role === 'user'
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : msg.error
                                ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
                                : 'border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-[#0F1520] dark:text-slate-100'
                          }`
                    }
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                    {hasTraces && (
                      <div
                        className={
                          isDock
                            ? 'mt-1.5 border-t border-white/10 pt-1.5'
                            : 'mt-3 border-t border-slate-200/80 pt-2 dark:border-slate-800'
                        }
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTraces((prev) => ({
                              ...prev,
                              [msg.id]: !isTraceOpen,
                            }))
                          }
                          className={
                            isDock
                              ? 'inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white'
                              : 'inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }
                        >
                          {isTraceOpen ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          <Wrench className="h-3 w-3" />
                          <span>{msg.traces!.length} ferramenta(s)</span>
                        </button>
                        {isTraceOpen && (
                          <div className="mt-1.5 space-y-1">
                            {msg.traces!.map((tr) => (
                              <div
                                key={tr.id}
                                className={
                                  isDock
                                    ? 'rounded bg-black/25 px-2 py-1 text-[11px] text-slate-300'
                                    : 'rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300'
                                }
                              >
                                <span className="font-mono font-semibold text-blue-600 dark:text-sky-400">
                                  {tr.toolName}
                                </span>
                                <span className="mx-1.5 opacity-50">·</span>
                                <span>{tr.resultSummary}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.pendingApproval && (
                      <div
                        className={
                          isDock
                            ? 'mt-2 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2'
                            : 'mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30'
                        }
                      >
                        <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          <span>{msg.pendingApproval.summary}</span>
                        </div>
                        <div className={isDock ? 'flex items-center gap-1.5' : 'mt-2 flex items-center gap-2'}>
                          <button
                            type="button"
                            disabled={resolvingId === msg.pendingApproval.id}
                            onClick={() =>
                              onApproval(msg.id, msg.pendingApproval!.id, 'approve')
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            <span>Aprovar</span>
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === msg.pendingApproval.id}
                            onClick={() =>
                              onApproval(msg.id, msg.pendingApproval!.id, 'deny')
                            }
                            className={
                              isDock
                                ? 'inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50'
                                : 'inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0F1520] dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50'
                            }
                          >
                            <X className="h-3 w-3" />
                            <span>Recusar</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {(loading || resolvingId) && (
              <div
                className={
                  isDock
                    ? 'flex items-center gap-2 text-[11px] text-sky-300'
                    : 'flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400'
                }
              >
                <span>{activityLabel}</span>
              </div>
            )}

            {stepWarning && (
              <div
                className={
                  isDock
                    ? 'rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200'
                    : 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
                }
              >
                {stepWarning}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>
      )}

      {/* Composer */}
      <div
        className={
          isDock
            ? 'shrink-0 border-t border-white/10 bg-[#141923] px-4 py-2'
            : 'shrink-0 border-t border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-[#0F1520]'
        }
      >
        {voiceError && (
          <div className="mx-auto mb-1.5 max-w-4xl text-[11px] text-red-400">{voiceError}</div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
          className={
            isDock
              ? 'mx-auto flex max-w-5xl items-center gap-2'
              : 'mx-auto flex max-w-4xl items-center gap-2.5'
          }
        >
          <input
            type="text"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder="Digite uma instrução..."
            className={
              isDock
                ? 'h-9 flex-1 rounded-lg border border-white/10 bg-[#0B0F17] px-3 text-xs text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none'
                : 'h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100'
            }
          />
          <button
            type="button"
            onClick={onToggleMic}
            title={listening ? 'Parar microfone' : 'Falar pelo microfone'}
            aria-label={listening ? 'Parar microfone' : 'Usar microfone'}
            className={
              isDock
                ? `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                    listening
                      ? 'border-red-500 bg-red-500 text-white hover:bg-red-600'
                      : 'border-white/10 bg-[#0B0F17] text-slate-300 hover:bg-white/10'
                  }`
                : `inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    listening
                      ? 'border-red-500 bg-red-500 text-white hover:bg-red-600'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-400 dark:hover:bg-slate-800'
                  }`
            }
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          {!isDock && (
            <button
              type="button"
              onClick={onToggleSpeak}
              title={speakReplies ? 'Silenciar respostas' : 'Ouvir respostas'}
              aria-label={speakReplies ? 'Silenciar respostas' : 'Ouvir respostas'}
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                speakReplies
                  ? 'border-blue-500/40 bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className={
              isDock
                ? 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap'
                : 'inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap'
            }
          >
            <Send className={isDock ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
            <span>Enviar</span>
          </button>
          {isDock && messages.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              title="Limpar conversa"
              aria-label="Limpar conversa"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0F17] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          {isDock && onExpandToChat && (
            <button
              type="button"
              onClick={onExpandToChat}
              title="Abrir Modo Chat"
              aria-label="Abrir Modo Chat"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0F17] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {isDock && (
            <button
              type="button"
              onClick={() => setDockExpanded(false)}
              title="Recolher"
              aria-label="Recolher"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0F17] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
