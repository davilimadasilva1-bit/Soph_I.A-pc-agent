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
  Bot,
  Eye,
  PanelRight,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AgentActivityEntry,
  AgentMediaItem,
  AgentProfile,
  ApiHealthResult,
  CharacterEmotion,
  ChatMessage,
  ProviderStatus,
  SophiaMode,
  SystemStatus,
} from '../types';
import { House3DScene, type AgentEmotionCommand, type CalledAgentCommand } from './House3DScene';
import { SpecialistAgentPanel } from './SpecialistAgentPanel';

const SPECIALIST_MESSAGES_KEY = 'sophia_specialist_agent_messages';

function detectPromptEmotion(text: string): CharacterEmotion | null {
  const clean = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/\b(comemor|celebr|parabens|viva|ebaa|show)\b/.test(clean)) return 'celebrate';
  if (/\b(feliz|alegre|sorri|happy|otimo|adorei)\b/.test(clean)) return 'happy';
  if (/\b(triste|sad|chatead|desanimad|pena|lamento)\b/.test(clean)) return 'sad';
  if (/\b(raiva|brav|irritad|angry|furi)\b/.test(clean)) return 'angry';
  if (/\b(neg|recus|nao pode|proibid|deny|disco[rn]d)\b/.test(clean)) return 'deny';
  if (/\b(acena|tchau|oi |ola |wave|bom dia|boa noite|boa tarde)\b/.test(clean)) return 'wave';
  if (/\b(olha.*cima|olha.*casa|olha.*ceu|telhado)\b/.test(clean)) return 'look_up';
  return null;
}

function normalizeNameForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadSpecialistMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(SPECIALIST_MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-40);
  } catch {
    return [];
  }
}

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
  const [viewMode, setViewMode] = useState<'house' | 'chat' | 'agent'>(() =>
    chatTriggerKey > 0 ? 'chat' : 'house'
  );
  const [agentSubMode, setAgentSubMode] = useState<'visual' | 'chat'>('visual');
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [showAgentPerms, setShowAgentPerms] = useState(false);
  const agentMenuRef = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState('');
  const [agentInput, setAgentInput] = useState('');
  const [agentMessages, setAgentMessages] = useState<ChatMessage[]>(() =>
    loadSpecialistMessages()
  );
  const [loading, setLoading] = useState(false);
  const [activityLabel, setActivityLabel] = useState<string>('pensando...');
  const [stepWarning, setStepWarning] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [specialistMedia, setSpecialistMedia] = useState<AgentMediaItem[]>([]);
  const [specialistLog, setSpecialistLog] = useState<AgentActivityEntry[]>([]);
  const [agentEmotion, setAgentEmotion] = useState<AgentEmotionCommand | null>(null);
  const [calledAgent, setCalledAgent] = useState<CalledAgentCommand | null>(null);
  const emotionTokenRef = useRef(0);
  const callTokenRef = useRef(0);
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
    try {
      localStorage.setItem(SPECIALIST_MESSAGES_KEY, JSON.stringify(agentMessages.slice(-40)));
    } catch {
      // ignore storage quota errors
    }
  }, [agentMessages]);

  useEffect(() => {
    if (prevChatTriggerRef.current !== chatTriggerKey) {
      prevChatTriggerRef.current = chatTriggerKey;
      prevConvIdRef.current = conversationId;
      setAgentMenuOpen(false);
      setViewMode('chat');
      return;
    }
    if (prevConvIdRef.current !== conversationId) {
      prevConvIdRef.current = conversationId;
      setAgentMenuOpen(false);
      setViewMode(messages.length > 0 ? 'chat' : 'house');
    }
  }, [chatTriggerKey, conversationId, messages.length]);

  useEffect(() => {
    if (prefillKey > 0 && prefillKey !== lastAppliedPrefillRef.current && prefillText) {
      lastAppliedPrefillRef.current = prefillKey;
      setAgentMenuOpen(false);
      setViewMode('chat');
      setInput(prefillText);
      onPrefillConsumed?.();
    }
  }, [prefillKey, prefillText, onPrefillConsumed]);

  useEffect(() => {
    if (!agentMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (agentMenuRef.current && !agentMenuRef.current.contains(e.target as Node)) {
        setAgentMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAgentMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [agentMenuOpen]);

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
      const inAgentMode = viewMode === 'agent';
      baseInputRef.current = (inAgentMode ? agentInput : input).trim();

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
        if (inAgentMode) {
          setAgentInput(combined);
        } else {
          setInput(combined);
        }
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
  }, [messages, loading]);

  const effectiveKey = primaryKey || vaultKeys[0] || null;

  const anyApiReady =
    Boolean(effectiveKey?.hasKey || effectiveKey?.provider === 'custom') ||
    providers.some((p) => p.configured);

  const pushActivity = (
    label: string,
    status: AgentActivityEntry['status'] = 'running'
  ) => {
    const clean = label.trim();
    if (!clean) return;
    setSpecialistLog((prev) => {
      const next = prev.map((item) =>
        item.status === 'running' ? { ...item, status: 'done' as const } : item
      );
      next.push({
        id: crypto.randomUUID(),
        label: clean.slice(0, 140),
        status,
        timestamp: new Date().toISOString(),
      });
      return next.slice(-25);
    });
  };

  const triggerEmotion = (
    emotion: CharacterEmotion,
    apiId?: string | null,
    durationMs = 5200
  ) => {
    emotionTokenRef.current += 1;
    setAgentEmotion({
      apiId: apiId ?? null,
      emotion,
      durationMs,
      token: emotionTokenRef.current,
    });
  };

  const matchesLabel = (normalizedText: string, rawLabel: string): boolean => {
    const label = normalizeNameForMatch(rawLabel);
    if (!label) return false;
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    return re.test(normalizedText);
  };

  const detectAndSummonByName = (text: string): string | null => {
    const norm = normalizeNameForMatch(text);
    if (!norm) return null;

    // Gather living agents strictly by their configured "Nome / Rótulo" (keyName)
    const candidates: Array<{ id: string; keyName: string }> = [];

    for (const api of apiHealthResults) {
      if (api.status === 'online' && api.id !== primaryKey?.id && api.keyName?.trim()) {
        candidates.push({ id: api.id, keyName: api.keyName.trim() });
      }
    }

    const primaryHealth = primaryKey
      ? apiHealthResults.find((r) => r.id === primaryKey.id)
      : undefined;
    const primaryOffline = Boolean(primaryKey && primaryHealth?.status === 'error');
    const primaryLabel = primaryKey?.keyName?.trim() || '';
    if (!primaryOffline && primaryLabel) {
      candidates.push({ id: '__primary__', keyName: primaryLabel });
    }

    // Match longest label first so more specific names win over shorter prefixes
    candidates.sort((a, b) => b.keyName.length - a.keyName.length);

    for (const cand of candidates) {
      if (matchesLabel(norm, cand.keyName)) {
        callTokenRef.current += 1;
        setCalledAgent({ query: cand.keyName, token: callTokenRef.current });
        return cand.id;
      }
    }

    return null;
  };

  const mergeMedia = (incoming?: AgentMediaItem[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    setSpecialistMedia((prev) => {
      const seen = new Set(prev.map((m) => m.src));
      const next = [...prev];
      for (const item of incoming) {
        if (!item?.src || seen.has(item.src)) continue;
        seen.add(item.src);
        next.unshift(item);
      }
      return next.slice(0, 24);
    });
  };

  async function sendPrompt(overrideText?: string, profile: AgentProfile = 'general') {
    const isSpecialist = profile === 'social_browser';
    const rawText = typeof overrideText === 'string' ? overrideText : isSpecialist ? agentInput : input;
    const text = rawText.trim();
    if (!text || loading) return;

    const currentList = isSpecialist ? agentMessages : messages;
    const updateList = isSpecialist ? setAgentMessages : onMessagesChange;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...currentList, userMsg];
    updateList(nextMessages);
    if (isSpecialist) {
      setAgentInput('');
    } else {
      setInput('');
    }
    setLoading(true);
    setActivityLabel(isSpecialist ? 'verificando navegador e arquivos...' : 'pensando...');
    setStepWarning(null);

    const targetApiId = isSpecialist ? detectAndSummonByName(text) : null;
    const promptEmotion = isSpecialist ? detectPromptEmotion(text) : null;
    if (isSpecialist) {
      pushActivity(`Solicitação: ${text.slice(0, 72)}`, 'running');
      triggerEmotion(promptEmotion || 'thinking', targetApiId, promptEmotion ? 6500 : 12000);
    }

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
            if (isSpecialist) pushActivity(evt.label, 'running');
          } else if (evt.type === 'warning' && typeof evt.warning === 'string') {
            setStepWarning(evt.warning);
            if (isSpecialist) pushActivity(evt.warning, 'denied');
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
          profile,
          stream: true,
        }),
      });

      const data = await readAgentResponse(res);

      const incomingMedia = Array.isArray(data.media)
        ? (data.media as AgentMediaItem[])
        : undefined;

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
        media: incomingMedia,
        pendingApproval: data.pendingApproval,
        stepWarning: typeof data.stepWarning === 'string' ? data.stepWarning : undefined,
      };

      updateList((prev) => [...prev, assistantMsg]);
      if (isSpecialist) {
        if (incomingMedia?.length) mergeMedia(incomingMedia);
        if (data.status === 'awaiting_approval') {
          pushActivity('Aguardando aprovação manual', 'denied');
          triggerEmotion('thinking', targetApiId, 9000);
        } else {
          const tracesArr = Array.isArray(data.traces) ? data.traces : [];
          const hasDenied = tracesArr.some((t: { status?: string }) => t.status === 'denied');
          const hasError = tracesArr.some((t: { status?: string }) => t.status === 'error');
          if (hasError) {
            pushActivity('Concluído com alertas', 'error');
            triggerEmotion('sad', targetApiId, 4800);
          } else if (hasDenied) {
            pushActivity('Ação bloqueada pela política', 'denied');
            triggerEmotion('deny', targetApiId, 4800);
          } else {
            pushActivity(
              tracesArr.length > 0 ? `Concluído (${tracesArr.length} ferramenta(s))` : 'Concluído',
              'done'
            );
            triggerEmotion(
              promptEmotion || (tracesArr.length > 0 ? 'celebrate' : 'happy'),
              targetApiId,
              5200
            );
          }
        }
      }
      if (assistantMsg.text && !assistantMsg.pendingApproval) {
        speakText(assistantMsg.text);
      }
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido.';
      if (isSpecialist) {
        pushActivity(`Erro: ${msg.slice(0, 90)}`, 'error');
        triggerEmotion('angry', targetApiId, 5200);
      }
      updateList((prev) => [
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
    decision: 'approve' | 'deny',
    profile: AgentProfile = 'general'
  ) {
    const updateList = profile === 'social_browser' ? setAgentMessages : onMessagesChange;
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

      const incomingMedia = Array.isArray(data.media)
        ? (data.media as AgentMediaItem[])
        : undefined;

      updateList((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          return {
            ...m,
            text:
              data.status === 'awaiting_approval'
                ? 'Ação anterior processada. Nova confirmação necessária:'
                : data.text || 'Operação finalizada.',
            traces: data.traces || m.traces,
            media: incomingMedia && incomingMedia.length > 0 ? incomingMedia : m.media,
            pendingApproval: data.pendingApproval,
            stepWarning:
              typeof data.stepWarning === 'string' ? data.stepWarning : m.stepWarning,
          };
        })
      );
      if (profile === 'social_browser') {
        if (incomingMedia?.length) mergeMedia(incomingMedia);
        if (decision === 'deny') {
          pushActivity('Ação recusada por você', 'denied');
          triggerEmotion('deny', null, 4500);
        } else {
          pushActivity('Ação aprovada executada', 'done');
          triggerEmotion('happy', null, 4800);
        }
      }
      onWorkspaceMutated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar operação.';
      if (profile === 'social_browser') {
        pushActivity(`Erro: ${msg.slice(0, 90)}`, 'error');
        triggerEmotion('angry', null, 4800);
      }
      updateList((prev) => [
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
        ? listening
          ? 'chatting'
          : 'idle'
        : viewMode === 'chat'
          ? messages.length > 0 || listening
            ? 'chatting'
            : 'idle'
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

  const selectAgentSubMode = (subMode: 'visual' | 'chat') => {
    setAgentSubMode(subMode);
    setViewMode('agent');
    setAgentMenuOpen(false);
  };

  const renderViewSwitcher = (tone: 'dark' | 'auto') => (
    <div
      role="group"
      aria-label="Modo de visualização do Assistente IA"
      className={
        tone === 'dark'
          ? 'relative inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 p-0.5'
          : 'relative inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/80'
      }
    >
      <button
        type="button"
        onClick={() => {
          setAgentMenuOpen(false);
          setViewMode('house');
        }}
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
        onClick={() => {
          setAgentMenuOpen(false);
          setViewMode('chat');
        }}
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
      <div ref={agentMenuRef} className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={agentMenuOpen}
          onClick={() => setAgentMenuOpen((open) => !open)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            viewMode === 'agent'
              ? tone === 'dark'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-blue-600 shadow-sm dark:bg-[#0F1520] dark:text-blue-400'
              : tone === 'dark'
                ? 'text-slate-300 hover:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          <span>Agente</span>
          <ChevronDown
            className={`h-3 w-3 opacity-80 transition-transform duration-200 ${
              agentMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <AnimatePresence>
          {agentMenuOpen && (
            <motion.div
              role="menu"
              aria-label="Escolher submodo do Agente"
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={
                tone === 'dark'
                  ? 'absolute left-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-white/15 bg-[#141923] p-1.5 shadow-2xl'
                  : 'absolute left-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700/80 dark:bg-[#141923]'
              }
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => selectAgentSubMode('visual')}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  viewMode === 'agent' && agentSubMode === 'visual'
                    ? tone === 'dark'
                      ? 'bg-blue-600/20 text-blue-300'
                      : 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                    : tone === 'dark'
                      ? 'text-slate-200 hover:bg-white/10'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className={
                    tone === 'dark'
                      ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sky-300'
                      : 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-blue-600 dark:bg-white/10 dark:text-sky-300'
                  }
                >
                  <Eye className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold leading-tight">Modo Visual</span>
                </span>
                {viewMode === 'agent' && agentSubMode === 'visual' && (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => selectAgentSubMode('chat')}
                className={`mt-0.5 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  viewMode === 'agent' && agentSubMode === 'chat'
                    ? tone === 'dark'
                      ? 'bg-blue-600/20 text-blue-300'
                      : 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                    : tone === 'dark'
                      ? 'text-slate-200 hover:bg-white/10'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className={
                    tone === 'dark'
                      ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-emerald-300'
                      : 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-emerald-600 dark:bg-white/10 dark:text-emerald-300'
                  }
                >
                  <MessageSquare className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold leading-tight">Modo Chat</span>
                </span>
                {viewMode === 'agent' && agentSubMode === 'chat' && (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  if (viewMode === 'house') {
    return (
      <div className="flex h-full min-h-0 flex-col bg-[#11151d]">
        <div className="min-h-0 flex-1">
          <House3DScene
            onOpenChat={() => setViewMode('chat')}
            sophiaMode={sophiaMode}
            sophiaStatusText={activityLabel}
            topBarLeft={renderViewSwitcher('dark')}
            apiHealthResults={apiHealthResults}
            apiHealthTesting={apiHealthTesting}
            onRetestApis={onRetestApis}
            primaryKey={primaryKey}
          />
        </div>
      </div>
    );
  }

  if (viewMode === 'agent') {
    const isVisual = agentSubMode === 'visual';
    const toggleSpeak = () => {
      setSpeakReplies((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('sophia_speak_replies', String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };
    const clearAgentMessages = () => {
      setAgentMessages([]);
      try {
        localStorage.removeItem(SPECIALIST_MESSAGES_KEY);
      } catch {
        // ignore
      }
    };

    if (isVisual) {
      return (
        <div className="flex h-full min-h-0 flex-col bg-[#11151d]">
          <div className="min-h-0 flex-1">
            <House3DScene
              onOpenChat={() => selectAgentSubMode('chat')}
              sophiaMode={sophiaMode}
              sophiaStatusText={activityLabel}
              topBarLeft={renderViewSwitcher('dark')}
              apiHealthResults={apiHealthResults}
              apiHealthTesting={apiHealthTesting}
              onRetestApis={onRetestApis}
              primaryKey={primaryKey}
              visualMode
              agentEmotion={agentEmotion}
              calledAgent={calledAgent}
              agentMedia={specialistMedia}
              onClearMedia={() => setSpecialistMedia([])}
              activityLog={specialistLog}
              onClearActivityLog={() => setSpecialistLog([])}
            />
          </div>
          <SpecialistAgentPanel
            variant="dock"
            messages={agentMessages}
            input={agentInput}
            onInputChange={setAgentInput}
            loading={loading}
            activityLabel={activityLabel}
            stepWarning={stepWarning}
            resolvingId={resolvingId}
            anyApiReady={anyApiReady}
            listening={listening}
            voiceError={voiceError}
            speakReplies={speakReplies}
            onToggleSpeak={toggleSpeak}
            onToggleMic={toggleMicrophone}
            onSend={(override) => sendPrompt(override, 'social_browser')}
            onApproval={(msgId, actionId, decision) =>
              handleApprovalDecision(msgId, actionId, decision, 'social_browser')
            }
            onClearMessages={clearAgentMessages}
            onExpandToChat={() => selectAgentSubMode('chat')}
          />
        </div>
      );
    }

    return (
      <div className="flex h-full flex-col bg-slate-50 dark:bg-[#0B0F17]">
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 dark:border-slate-800 dark:bg-[#0F1520]">
          {renderViewSwitcher('auto')}

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAgentPerms((p) => !p)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showAgentPerms
                  ? 'border-blue-500/40 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Permissões</span>
            </button>
            {agentMessages.length > 0 && (
              <button
                type="button"
                onClick={clearAgentMessages}
                title="Limpar conversa do agente"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Limpar</span>
              </button>
            )}
          </div>
        </div>

        <SpecialistAgentPanel
          variant="full"
          messages={agentMessages}
          input={agentInput}
          onInputChange={setAgentInput}
          loading={loading}
          activityLabel={activityLabel}
          stepWarning={stepWarning}
          resolvingId={resolvingId}
          anyApiReady={anyApiReady}
          listening={listening}
          voiceError={voiceError}
          speakReplies={speakReplies}
          onToggleSpeak={toggleSpeak}
          onToggleMic={toggleMicrophone}
          onSend={(override) => sendPrompt(override, 'social_browser')}
          onApproval={(msgId, actionId, decision) =>
            handleApprovalDecision(msgId, actionId, decision, 'social_browser')
          }
          onClearMessages={clearAgentMessages}
          showPermissions={showAgentPerms}
        />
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
