import { useState, useRef, useEffect } from 'react';
import {
  Send,
  ShieldAlert,
  Check,
  X,
  Wrench,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Home,
  MessageSquare,
  PanelRight,
  Maximize2,
} from 'lucide-react';
import type { ApiHealthResult, ChatMessage, ProviderStatus, SystemStatus } from '../types';
import { House3DScene } from './House3DScene';
import type { NotebookRoomTarget, SophiaMode } from '../data/sophiaCharacter';

interface AgentViewProps {
  conversationId: string;
  chatTriggerKey?: number;
  prefillText?: string | null;
  prefillKey?: number;
  onPrefillConsumed?: () => void;
  providers: ProviderStatus[];
  primaryKey?: SystemStatus['primaryKey'];
  vaultKeys?: SystemStatus['vaultKeys'];
  apiHealthResults?: ApiHealthResult[];
  apiHealthTesting?: boolean;
  onRetestApis?: () => void;
  messages: ChatMessage[];
  tokenSaver: boolean;
  maxSteps: number;
  onMessagesChange: (updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => void;
  onWorkspaceMutated: () => void;
}

export function AgentView({
  conversationId,
  chatTriggerKey = 0,
  prefillText = null,
  prefillKey = 0,
  onPrefillConsumed,
  providers,
  primaryKey,
  vaultKeys = [],
  apiHealthResults = [],
  apiHealthTesting = false,
  onRetestApis,
  messages,
  tokenSaver,
  maxSteps,
  onMessagesChange,
  onWorkspaceMutated,
}: AgentViewProps) {
  const [viewMode, setViewMode] = useState<'house' | 'chat'>(() =>
    chatTriggerKey > 0 ? 'chat' : 'house'
  );
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [activityLabel, setActivityLabel] = useState<string>('pensando...');
  const [stepWarning, setStepWarning] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sophia_speak_replies') === 'true';
    } catch {
      return false;
    }
  });
  const [showOfficeLive, setShowOfficeLive] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('sophia_live_office');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [dockChatOpen, setDockChatOpen] = useState<boolean>(false);
  const [chatRoomTarget, setChatRoomTarget] = useState<NotebookRoomTarget | null>(null);
  const dockInputRef = useRef<HTMLInputElement>(null);
  const dockBottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{
    stop: () => void;
    abort: () => void;
  } | null>(null);
  const baseInputRef = useRef<string>('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const prevChatTriggerRef = useRef<number>(chatTriggerKey);
  const prevConvIdRef = useRef<string>(conversationId);
  const lastAppliedPrefillRef = useRef<number>(0);

  useEffect(() => {
    if (prevChatTriggerRef.current !== chatTriggerKey) {
      prevChatTriggerRef.current = chatTriggerKey;
      prevConvIdRef.current = conversationId;
      setViewMode('chat');
      return;
    }
    if (prevConvIdRef.current !== conversationId) {
      prevConvIdRef.current = conversationId;
      setViewMode(messages.length > 0 ? 'chat' : 'house');
    }
  }, [chatTriggerKey, conversationId, messages.length]);

  useEffect(() => {
    if (prefillKey > 0 && prefillKey !== lastAppliedPrefillRef.current && prefillText) {
      lastAppliedPrefillRef.current = prefillKey;
      setViewMode('chat');
      setInput(prefillText);
      onPrefillConsumed?.();
    }
  }, [prefillKey, prefillText, onPrefillConsumed]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  function speakText(text: string) {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = text.replace(/[`*_#>-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean.slice(0, 600));
      utterance.lang = 'pt-BR';
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    } catch {
      // ignore synthesis errors
    }
  }

  async function toggleMicrophone() {
    setVoiceError(null);
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setVoiceError('Reconhecimento de voz não disponível neste navegador.');
      return;
    }

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      setVoiceError('Permissão do microfone negada. Libere o acesso ao microfone no navegador ou sistema.');
      return;
    }

    try {
      type RecognitionLike = {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: {
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      const recognition = new (SpeechRecognitionCtor as new () => RecognitionLike)();
      recognition.lang = 'pt-BR';
      recognition.continuous = true;
      recognition.interimResults = true;
      baseInputRef.current = input.trim();

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const chunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalText += chunk;
          } else {
            interimText += chunk;
          }
        }
        const combined = [baseInputRef.current, finalText.trim(), interimText.trim()]
          .filter(Boolean)
          .join(' ');
        setInput(combined);
      };

      recognition.onerror = (event) => {
        const code = event.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('Acesso ao microfone bloqueado. Permita o uso nas configurações.');
        } else if (code === 'no-speech') {
          setVoiceError('Nenhuma fala detectada. Tente falar mais perto do microfone.');
        } else if (code !== 'aborted') {
          setVoiceError('Erro ao captar áudio do microfone.');
        }
        setListening(false);
      };

      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setVoiceError('Não foi possível iniciar o microfone.');
      setListening(false);
    }
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (dockChatOpen) {
      dockBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, dockChatOpen]);

  useEffect(() => {
    if (viewMode === 'house' && dockChatOpen) {
      const t = setTimeout(() => dockInputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [viewMode, dockChatOpen]);

  const effectiveKey = primaryKey || vaultKeys[0] || null;

  const anyApiReady =
    Boolean(effectiveKey?.hasKey || effectiveKey?.provider === 'custom') ||
    providers.some((p) => p.configured);

  async function sendPrompt() {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    onMessagesChange(nextMessages);
    setInput('');
    setLoading(true);
    setActivityLabel('pensando...');
    setStepWarning(null);

    async function readAgentResponse(res: Response) {
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Falha ao consultar o agente.');
      }
      if (!contentType.includes('application/x-ndjson') || !res.body) {
        return res.json();
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: Record<string, unknown> | null = null;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          const evt = JSON.parse(line);
          if (evt.type === 'status' && typeof evt.label === 'string') {
            setActivityLabel(evt.label);
          } else if (evt.type === 'warning' && typeof evt.warning === 'string') {
            setStepWarning(evt.warning);
          } else if (evt.type === 'result') {
            finalResult = evt.data;
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Falha ao consultar o agente.');
          }
        }
      }
      if (buffer.trim()) {
        const evt = JSON.parse(buffer.trim());
        if (evt.type === 'result') finalResult = evt.data;
        if (evt.type === 'error') throw new Error(evt.error || 'Falha ao consultar o agente.');
      }
      if (!finalResult) {
        throw new Error('Resposta incompleta do servidor.');
      }
      return finalResult;
    }

    try {
      const historyPayload = nextMessages
        .filter((m) => !m.error && m.text.trim().length > 0)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: historyPayload,
          apiKeyId: effectiveKey?.id,
          model: effectiveKey?.modelName,
          tokenSaver,
          maxSteps,
          stream: true,
        }),
      });

      const data = await readAgentResponse(res);

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text:
          data.status === 'awaiting_approval'
            ? 'Solicitação pausada aguardando sua autorização para prosseguir:'
            : data.text || 'Concluído.',
        timestamp: new Date().toISOString(),
        model: data.model,
        traces: data.traces || [],
        pendingApproval: data.pendingApproval,
        stepWarning: typeof data.stepWarning === 'string' ? data.stepWarning : undefined,
      };

      onMessagesChange((prev) => [...prev, assistantMsg]);
      if (assistantMsg.text && !assistantMsg.pendingApproval) {
        speakText(assistantMsg.text);
      }
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido.';
      onMessagesChange((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: msg,
          timestamp: new Date().toISOString(),
          error: msg,
        },
      ]);
    } finally {
      setLoading(false);
      setStepWarning(null);
    }
  }

  async function handleApprovalDecision(
    messageId: string,
    actionId: string,
    decision: 'approve' | 'deny'
  ) {
    setResolvingId(actionId);
    setActivityLabel(decision === 'approve' ? 'executando ação aprovada...' : 'recusando ação...');
    try {
      const res = await fetch('/api/agent/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, decision, stream: true }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Erro ao processar decisão.');
      }
      let data: any = null;
      if (contentType.includes('application/x-ndjson') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            const evt = JSON.parse(line);
            if (evt.type === 'status' && typeof evt.label === 'string') {
              setActivityLabel(evt.label);
            } else if (evt.type === 'warning' && typeof evt.warning === 'string') {
              setStepWarning(evt.warning);
            } else if (evt.type === 'result') {
              data = evt.data;
            } else if (evt.type === 'error') {
              throw new Error(evt.error || 'Erro ao processar decisão.');
            }
          }
        }
        if (buffer.trim()) {
          const evt = JSON.parse(buffer.trim());
          if (evt.type === 'result') data = evt.data;
          if (evt.type === 'error') throw new Error(evt.error || 'Erro ao processar decisão.');
        }
      } else {
        data = await res.json();
      }
      if (!data) {
        throw new Error('Resposta incompleta do servidor.');
      }

      onMessagesChange((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          return {
            ...m,
            text:
              data.status === 'awaiting_approval'
                ? 'Ação anterior processada. Nova confirmação necessária:'
                : data.text || 'Operação finalizada.',
            traces: data.traces || m.traces,
            pendingApproval: data.pendingApproval,
            stepWarning:
              typeof data.stepWarning === 'string' ? data.stepWarning : m.stepWarning,
          };
        })
      );
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar operação.';
      onMessagesChange((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: msg,
          timestamp: new Date().toISOString(),
          error: msg,
        },
      ]);
    } finally {
      setResolvingId(null);
      setStepWarning(null);
    }
  }

  function formatCapabilityLabel(key: string): string {
    const map: Record<string, string> = {
      listAndFind: 'Busca',
      readFile: 'Leitura',
      createOrEditFile: 'Edição',
      deleteFile: 'Exclusão',
      runCli: 'CLI',
      runMcpTool: 'MCP',
    };
    return map[key] || key;
  }

  const sophiaMode: SophiaMode =
    loading || resolvingId
      ? 'working'
      : viewMode === 'house'
        ? dockChatOpen || listening
          ? 'chatting'
          : 'idle'
        : messages.length > 0 || listening
          ? 'chatting'
          : 'idle';

  const toggleOfficeLive = () => {
    setShowOfficeLive((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sophia_live_office', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const renderViewSwitcher = (tone: 'dark' | 'auto') => (
    <div
      role="group"
      aria-label="Modo de visualização do Assistente IA"
      className={
        tone === 'dark'
          ? 'inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 p-0.5'
          : 'inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/80'
      }
    >
      <button
        type="button"
        onClick={() => setViewMode('house')}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
          viewMode === 'house'
            ? tone === 'dark'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-blue-600 shadow-sm dark:bg-[#0F1520] dark:text-blue-400'
            : tone === 'dark'
              ? 'text-slate-300 hover:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
        }`}
      >
        <Home className="h-3.5 w-3.5" />
        <span>Casa</span>
      </button>
      <button
        type="button"
        onClick={() => setViewMode('chat')}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
          viewMode === 'chat'
            ? tone === 'dark'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-blue-600 shadow-sm dark:bg-[#0F1520] dark:text-blue-400'
            : tone === 'dark'
              ? 'text-slate-300 hover:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
        }`}
      >
        <MessageSquare className="h-3.5 w-3.5" />
        <span>Chat</span>
      </button>
    </div>
  );

  if (viewMode === 'house') {
    const roomLocationLabel =
      chatRoomTarget === 'bedroom'
        ? 'no quarto'
        : chatRoomTarget === 'office'
          ? 'na sala da diretoria'
          : 'no escritório';

    return (
      <div className="flex h-full min-h-0 flex-col bg-[#11151d]">
        <div className="min-h-0 flex-1">
          <House3DScene
            onOpenChat={() => setViewMode('chat')}
            onNotebookClick={(room) => {
              setChatRoomTarget(room);
              setDockChatOpen(true);
            }}
            chatRoomTarget={chatRoomTarget}
            sophiaMode={sophiaMode}
            sophiaStatusText={activityLabel}
            topBarLeft={renderViewSwitcher('dark')}
            apiHealthResults={apiHealthResults}
            apiHealthTesting={apiHealthTesting}
            onRetestApis={onRetestApis}
            primaryKey={primaryKey}
          />
        </div>

        {dockChatOpen && (
          <div className="flex h-[260px] shrink-0 flex-col border-t border-white/15 bg-[#0F1520] text-slate-100">
            {/* Slim Dock Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141923] px-4 py-1.5">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="font-semibold text-white">soph_I.A</span>
                <span className="text-slate-500">·</span>
                <span className="truncate text-sky-300">
                  {loading || resolvingId
                    ? activityLabel
                    : listening
                      ? 'ouvindo...'
                      : roomLocationLabel}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('chat')}
                  title="Abrir chat em tela cheia"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Expandir</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDockChatOpen(false);
                    setChatRoomTarget(null);
                  }}
                  title="Fechar chat e deixar a soph_I.A voltar para a rotina"
                  aria-label="Fechar chat"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {!anyApiReady && (
              <div className="shrink-0 border-b border-amber-900/50 bg-amber-950/40 px-4 py-1.5 text-[11px] text-amber-200">
                Configure sua chave na aba Chaves de API no menu lateral para conversar.
              </div>
            )}

            {/* Compact Scrollable Messages */}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2.5 space-y-2.5">
              {messages.length === 0 ? (
                <div className="py-3 text-center text-xs text-slate-400">
                  A soph_I.A apareceu {roomLocationLabel}. Digite ou fale abaixo para conversar.
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg border px-3 py-1.5 text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'border-blue-500/40 bg-blue-600 text-white'
                          : msg.error
                            ? 'border-red-900/60 bg-red-950/40 text-red-200'
                            : 'border-white/10 bg-[#182030] text-slate-100'
                      }`}
                    >
                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                      {msg.pendingApproval && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
                          <span className="text-[11px] text-amber-300">
                            {msg.pendingApproval.summary}
                          </span>
                          <button
                            type="button"
                            disabled={resolvingId === msg.pendingApproval.id}
                            onClick={() =>
                              handleApprovalDecision(
                                msg.id,
                                msg.pendingApproval!.id,
                                'approve'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            Aprovar
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === msg.pendingApproval.id}
                            onClick={() =>
                              handleApprovalDecision(
                                msg.id,
                                msg.pendingApproval!.id,
                                'deny'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50"
                          >
                            <X className="h-3 w-3" />
                            Recusar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {(loading || resolvingId) && (
                <div className="flex items-center gap-2 pl-1 text-[11px] text-sky-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
                  <span>{activityLabel}</span>
                </div>
              )}
              <div ref={dockBottomRef} />
            </div>

            {/* Dock Composer */}
            <div className="shrink-0 border-t border-white/10 bg-[#141923] px-4 py-2">
              {voiceError && (
                <div className="mb-1 text-[11px] text-red-400">{voiceError}</div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (listening) {
                    try {
                      recognitionRef.current?.stop();
                    } catch {
                      // ignore
                    }
                    setListening(false);
                  }
                  sendPrompt();
                }}
                className="flex items-center gap-2"
              >
                <input
                  ref={dockInputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Converse com a soph_I.A..."
                  className="h-9 flex-1 rounded-lg border border-white/10 bg-[#0B0F17] px-3 text-xs text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={toggleMicrophone}
                  title={listening ? 'Parar microfone' : 'Falar pelo microfone'}
                  aria-label={listening ? 'Parar microfone' : 'Usar microfone'}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                    listening
                      ? 'border-red-500 bg-red-500 text-white hover:bg-red-600'
                      : 'border-white/10 bg-[#0B0F17] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 dark:border-slate-800 dark:bg-[#0F1520]">
        {renderViewSwitcher('auto')}

        <button
          type="button"
          onClick={toggleOfficeLive}
          title={showOfficeLive ? 'Ocultar escritório ao vivo' : 'Mostrar escritório ao vivo'}
          className={`hidden lg:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            showOfficeLive
              ? 'border-blue-500/40 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
          <span>Escritório ao vivo</span>
        </button>
      </div>

      {!anyApiReady && (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          Nenhuma chave real ativa detectada. Configure sua chave na aba Chaves de API no menu lateral para ativar a assistente.
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {messages.map((msg) => {
            const hasTraces = Boolean(msg.traces && msg.traces.length > 0);
            const isTraceOpen = expandedTraces[msg.id] ?? true;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {msg.role === 'user' ? 'Você' : 'soph_I.A'}
                  </span>
                  {msg.model && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{msg.model}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {new Date(msg.timestamp).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                <div
                  className={`w-full max-w-3xl rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'border-blue-600/30 bg-blue-600 text-white'
                      : msg.error
                        ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200'
                        : 'border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-[#111723] dark:text-slate-200'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                  {msg.stepWarning && (
                    <div className="mt-2.5 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                      {msg.stepWarning}
                    </div>
                  )}

                  {/* Tool Execution Trace */}
                  {hasTraces && msg.traces && (
                    <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTraces((prev) => ({
                            ...prev,
                            [msg.id]: !isTraceOpen,
                          }))
                        }
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        {isTraceOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <Wrench className="h-3.5 w-3.5" />
                        <span>
                          {msg.traces.length} chamada(s) de ferramenta MCP/CLI
                        </span>
                      </button>

                      {isTraceOpen && (
                        <div className="mt-2 space-y-1.5">
                          {msg.traces.map((trace) => (
                            <div
                              key={trace.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#0B0F17]"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <code className="font-mono font-medium text-slate-900 dark:text-slate-100">
                                  {trace.toolName}
                                </code>
                                <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                                  {JSON.stringify(trace.args)}
                                </span>
                              </div>
                              <span
                                className={`font-medium whitespace-nowrap shrink-0 ${
                                  trace.status === 'executed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : trace.status === 'awaiting_approval'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {trace.resultSummary}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Interactive Approval Gate */}
                  {msg.pendingApproval && (
                    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800/70 dark:bg-amber-950/20">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Confirmação necessária ·{' '}
                              {formatCapabilityLabel(msg.pendingApproval.capabilityKey)}
                            </h4>
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                              {msg.pendingApproval.summary}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap">
                          Risco: {msg.pendingApproval.riskLevel === 'high' ? 'Alto' : 'Médio'}
                        </span>
                      </div>

                      <div className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200 break-all">
                        {msg.pendingApproval.target}
                      </div>

                      {(msg.pendingApproval.previewBefore !== undefined ||
                        msg.pendingApproval.previewAfter !== undefined) && (
                        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                          {msg.pendingApproval.previewBefore !== undefined && (
                            <div>
                              <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                Conteúdo atual
                              </div>
                              <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                                {msg.pendingApproval.previewBefore || '(vazio)'}
                              </pre>
                            </div>
                          )}
                          {msg.pendingApproval.previewAfter !== undefined && (
                            <div>
                              <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                Novo conteúdo proposto
                              </div>
                              <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                                {msg.pendingApproval.previewAfter || '(vazio)'}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={resolvingId === msg.pendingApproval.id}
                          onClick={() =>
                            handleApprovalDecision(
                              msg.id,
                              msg.pendingApproval!.id,
                              'approve'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprovar e executar
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === msg.pendingApproval.id}
                          onClick={() =>
                            handleApprovalDecision(
                              msg.id,
                              msg.pendingApproval!.id,
                              'deny'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                          Recusar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {(loading || resolvingId) && (
            <div className="flex flex-wrap items-center gap-3 pl-1 text-[11px]">
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
                <span className="font-medium">{activityLabel}</span>
              </div>
              {stepWarning && (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  {stepWarning}
                </span>
              )}
            </div>
          )}

          {!loading && !resolvingId && listening && (
            <div className="flex items-center gap-2 pl-1 text-[11px] text-red-600 dark:text-red-400">
              <span className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
              <span className="font-medium">ouvindo...</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Prompt composer */}
      <div className="border-t border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-[#0F1520]">
        {voiceError && (
          <div className="mx-auto mb-2 max-w-4xl text-[11px] text-red-600 dark:text-red-400">
            {voiceError}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (listening) {
              try {
                recognitionRef.current?.stop();
              } catch {
                // ignore
              }
              setListening(false);
            }
            sendPrompt();
          }}
          className="mx-auto flex max-w-4xl items-end gap-2.5"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (listening) {
                  try {
                    recognitionRef.current?.stop();
                  } catch {
                    // ignore
                  }
                  setListening(false);
                }
                sendPrompt();
              }
            }}
            placeholder="Peça à soph_I.A para encontrar, ler, editar, apagar arquivos ou rodar comandos CLI..."
            className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
          />
          <button
            type="button"
            onClick={toggleMicrophone}
            title={listening ? 'Parar gravação de voz' : 'Falar usando o microfone'}
            aria-label={listening ? 'Parar microfone' : 'Usar microfone'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors shrink-0 ${
              listening
                ? 'border-red-500 bg-red-500 text-white hover:bg-red-600'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !speakReplies;
              setSpeakReplies(next);
              if (!next) {
                try {
                  window.speechSynthesis?.cancel();
                } catch {
                  // ignore
                }
              }
              try {
                localStorage.setItem('sophia_speak_replies', String(next));
              } catch {
                // ignore
              }
            }}
            title={speakReplies ? 'Desativar leitura em voz alta' : 'Ler respostas em voz alta'}
            aria-label={speakReplies ? 'Silenciar respostas' : 'Ouvir respostas'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors shrink-0 ${
              speakReplies
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            Enviar
          </button>
        </form>
      </div>
        </div>

        {showOfficeLive && (
          <div className="hidden lg:flex w-[380px] xl:w-[440px] shrink-0 flex-col border-l border-slate-200 dark:border-slate-800">
            <House3DScene
              compact
              sophiaMode={sophiaMode}
              sophiaStatusText={activityLabel}
              onOpenChat={() => {}}
              onExpand={() => setViewMode('house')}
              apiHealthResults={apiHealthResults}
              apiHealthTesting={apiHealthTesting}
              primaryKey={primaryKey}
            />
          </div>
        )}
      </div>
    </div>
  );
}
