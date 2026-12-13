import { useState } from 'react';
import { Package, CheckCircle2, FileCode2, Cpu } from 'lucide-react';
import type { ProviderStatus } from '../types';

interface ExeBuildViewProps {
  providers: ProviderStatus[];
  platform: string;
}

const BUILD_FILES = [
  {
    file: 'electron/main.cjs',
    role: 'Inicializa o servidor local em porta livre e abre a janela desktop nativa.',
  },
  {
    file: 'electron/preload.cjs',
    role: 'Ponte segura para seleção nativa de pastas do Windows via dialog.',
  },
  {
    file: 'electron-builder.yml',
    role: 'Gera o instalador Windows (NSIS) e a versão portátil .exe.',
  },
];

export function ExeBuildView({ providers, platform }: ExeBuildViewProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Desktop App Hero Summary */}
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111723]">
          <div className="flex items-center gap-5">
            {!imgError ? (
              <img
                src="/src/assets/images/sophia_app_icon_1797185865132.jpg"
                alt="Ícone do aplicativo desktop soph_I.A"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-20 w-20 rounded-2xl border border-slate-200 object-cover dark:border-slate-700"
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900 text-blue-400">
                <Package className="h-9 w-9" />
              </div>
            )}

            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Empacotamento Desktop Windows (.EXE)
              </h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                O aplicativo está preparado para ser empacotado para Windows. Você pode utilizar o recurso de compartilhamento (Share) do Google AI Studio para exportar ou clonar o projeto a qualquer momento.
              </p>
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Ambiente atual: <span className="font-mono">{platform}</span> · Alvo de build:{' '}
                <span className="font-mono">win32 x64 (NSIS + Portable)</span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Share instructions */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Exportação e Compartilhamento
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Para exportar o código completo ou compartilhar o projeto com outras pessoas, você pode usar o botão <strong>Share</strong> (Compartilhar) no canto superior direito da interface do Google AI Studio. Isso permite clonar ou baixar todos os arquivos instantaneamente.
            </p>
          </div>

          {/* Build Files Checklist */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Arquivos de Build Configurados
            </h3>
            <div className="mt-4 space-y-3">
              {BUILD_FILES.map((item) => (
                <div
                  key={item.file}
                  className="flex items-start gap-3 rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0F17]"
                >
                  <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.file}
                      </code>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {item.role}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Read-only server providers status */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111723]">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              APIs de Inteligência Artificial no Ambiente do Servidor
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Status detectado a partir das variáveis de ambiente protegidas do processo servidor.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {providers.map((prov) => (
              <div
                key={prov.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-[#0B0F17]"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {prov.label}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {prov.note}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    prov.configured
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {prov.configured ? 'Disponível' : 'Não definido'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
