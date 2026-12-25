import { useState, useEffect, useCallback } from 'react';
import {
  Folder,
  FileText,
  Search,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  ArrowUp,
  Lock,
  Download,
} from 'lucide-react';
import type { FileEntry, SearchMatch, TrashItem } from '../types';

interface FilesViewProps {
  workspaceRoot: string;
  targetFolder?: string | null;
  navigationKey?: number;
  onWorkspaceMutated: () => void;
}

export function FilesView({
  workspaceRoot,
  targetFolder,
  navigationKey,
  onWorkspaceMutated,
}: FilesViewProps) {
  const [currentPath, setCurrentPath] = useState(targetFolder || '.');
  const [resolvedPath, setResolvedPath] = useState(workspaceRoot);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<{
    path: string;
    relativePath: string;
    content: string;
    originalContent: string;
    isProtected: boolean;
  } | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'name' | 'content'>('name');
  const [searchResults, setSearchResults] = useState<SearchMatch[] | null>(null);

  const [showTrash, setShowTrash] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);

  const [newFileModal, setNewFileModal] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const loadDirectory = useCallback(async (target: string) => {
    setLoadingDir(true);
    setDirError(null);
    try {
      const res = await fetch(`/api/files?path=${encodeURIComponent(target)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao listar diretório.');
      setEntries(data.entries || []);
      setResolvedPath(data.currentPath || target);
      setCurrentPath(data.currentPath || target);
    } catch (err: unknown) {
      setDirError(err instanceof Error ? err.message : 'Erro ao carregar pasta.');
    } finally {
      setLoadingDir(false);
    }
  }, []);

  const loadTrash = useCallback(async () => {
    try {
      const res = await fetch('/api/trash');
      const data = await res.json();
      setTrashItems(data.items || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setShowTrash(false);
    setSearchResults(null);
    loadDirectory(targetFolder || '.');
    loadTrash();
  }, [loadDirectory, loadTrash, targetFolder, navigationKey]);

  async function openFile(filePath: string) {
    setFileLoading(true);
    setStatusMessage(null);
    setConfirmDeletePath(null);
    try {
      const res = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao abrir arquivo.');
      setSelectedFile({
        path: data.path,
        relativePath: data.relativePath,
        content: data.content,
        originalContent: data.content,
        isProtected: data.isProtected,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível ler o arquivo.',
      });
    } finally {
      setFileLoading(false);
    }
  }

  async function handleSaveFile() {
    if (!selectedFile) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: selectedFile.path,
          content: selectedFile.content,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar.');
      setSelectedFile((prev) =>
        prev ? { ...prev, originalContent: prev.content } : null
      );
      setStatusMessage({
        type: 'ok',
        text: `Arquivo salvo (${data.bytesWritten} bytes).`,
      });
      loadDirectory(currentPath);
      onWorkspaceMutated();
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao gravar arquivo.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteFile(targetPath: string) {
    setStatusMessage(null);
    try {
      const res = await fetch('/api/files/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: targetPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao apagar.');
      setConfirmDeletePath(null);
      if (selectedFile?.path === targetPath) {
        setSelectedFile(null);
      }
      setStatusMessage({
        type: 'ok',
        text: data.movedToTrash
          ? 'Arquivo movido para a lixeira segura.'
          : 'Arquivo removido do disco.',
      });
      loadDirectory(currentPath);
      loadTrash();
      onWorkspaceMutated();
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao apagar arquivo.',
      });
    }
  }

  async function handleCreateFile() {
    const clean = newFileName.trim();
    if (!clean) return;
    const separator = resolvedPath.includes('\\') ? '\\' : '/';
    const target = `${resolvedPath}${separator}${clean}`;
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: target, content: '' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao criar arquivo.');
      setNewFileModal(false);
      setNewFileName('');
      await loadDirectory(currentPath);
      await openFile(data.path);
      onWorkspaceMutated();
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao criar arquivo.',
      });
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await fetch(
        `/api/files/search?q=${encodeURIComponent(searchQuery)}&mode=${searchMode}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro na busca.');
      setSearchResults(data.matches || []);
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao pesquisar.',
      });
    }
  }

  function handleDownloadFile(filePath: string, fileName?: string) {
    const url = `/api/files/download?path=${encodeURIComponent(filePath)}`;
    const link = document.createElement('a');
    link.href = url;
    if (fileName) {
      link.download = fileName;
    }
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function handleRestoreTrash(id: string) {
    try {
      const res = await fetch('/api/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao restaurar.');
      setStatusMessage({
        type: 'ok',
        text: `Restaurado: ${data.restored.originalName}`,
      });
      loadTrash();
      loadDirectory(currentPath);
      onWorkspaceMutated();
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao restaurar item.',
      });
    }
  }

  function goParent() {
    const sep = resolvedPath.includes('\\') ? '\\' : '/';
    const parts = resolvedPath.split(sep).filter(Boolean);
    if (parts.length <= 1) return;
    const prefix = resolvedPath.startsWith('/') ? '/' : '';
    const parent = prefix + parts.slice(0, -1).join(sep);
    loadDirectory(parent);
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  const isDirty =
    selectedFile !== null && selectedFile.content !== selectedFile.originalContent;

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-3 dark:border-slate-800">
        <form onSubmit={handleSearch} className="flex flex-1 items-center gap-2 min-w-[260px]">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) setSearchResults(null);
              }}
              placeholder="Buscar arquivos no PC..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSearchMode('name')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                searchMode === 'name'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Nome
            </button>
            <button
              type="button"
              onClick={() => setSearchMode('content')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                searchMode === 'content'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Conteúdo
            </button>
          </div>

          <button
            type="submit"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Encontrar
          </button>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setNewFileModal((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo arquivo
          </button>
          <button
            type="button"
            onClick={() => {
              setShowTrash((v) => !v);
              loadTrash();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap ${
              showTrash
                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Lixeira ({trashItems.length})
          </button>
        </div>
      </div>

      {newFileModal && (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/50">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Criar arquivo em <code className="font-mono">{resolvedPath}</code>:
          </span>
          <input
            type="text"
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            placeholder="ex: notas.md"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleCreateFile}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            Criar
          </button>
          <button
            type="button"
            onClick={() => setNewFileModal(false)}
            className="rounded-lg px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400"
          >
            Cancelar
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          className={`border-b px-6 py-2 text-xs ${
            statusMessage.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Main split */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left directory / search / trash list */}
        <div className="flex flex-col overflow-y-auto border-b border-slate-200 lg:col-span-5 lg:border-b-0 lg:border-r dark:border-slate-800">
          {showTrash ? (
            <div className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Lixeira Segura
                </h3>
                <button
                  type="button"
                  onClick={() => setShowTrash(false)}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  Voltar aos arquivos
                </button>
              </div>
              {trashItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum arquivo apagado recentemente.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {trashItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {item.originalName}
                        </div>
                        <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                          {item.originalPath}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                          {formatBytes(item.size)} ·{' '}
                          {new Date(item.deletedAt).toLocaleString('pt-BR')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRestoreTrash(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restaurar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : searchResults !== null ? (
            <div className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Resultados da busca ({searchResults.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setSearchResults(null);
                    setSearchQuery('');
                  }}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  Limpar busca
                </button>
              </div>
              {searchResults.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum arquivo correspondente encontrado.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {searchResults.map((match) => (
                    <button
                      key={`${match.path}-${match.lineNumber ?? 0}`}
                      type="button"
                      onClick={() =>
                        match.type === 'directory'
                          ? loadDirectory(match.path)
                          : openFile(match.path)
                      }
                      className="flex w-full items-start gap-2.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-900/60"
                    >
                      {match.type === 'directory' ? (
                        <Folder className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                      ) : (
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {match.relativePath}
                        </div>
                        {match.snippet && (
                          <div className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                            Linha {match.lineNumber}: {match.snippet}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
                <div className="truncate font-mono text-xs text-slate-600 dark:text-slate-400">
                  {resolvedPath}
                </div>
                <button
                  type="button"
                  onClick={goParent}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                  Subir
                </button>
              </div>

              {dirError && (
                <div className="p-4 text-xs text-red-600 dark:text-red-400">
                  {dirError}
                </div>
              )}

              {loadingDir ? (
                <div className="p-4 text-xs text-slate-500">Carregando pasta...</div>
              ) : entries.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Pasta vazia. Crie um arquivo ou use o assistente IA.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {entries.map((entry) => (
                    <div
                      key={entry.path}
                      className={`flex items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                        selectedFile?.path === entry.path
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          entry.type === 'directory'
                            ? loadDirectory(entry.path)
                            : openFile(entry.path)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        {entry.type === 'directory' ? (
                          <Folder className="h-4 w-4 shrink-0 text-blue-500" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {entry.name}
                        </span>
                        {entry.isProtected && (
                          <Lock className="h-3 w-3 shrink-0 text-amber-500" />
                        )}
                      </button>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {entry.type === 'directory' ? 'Pasta' : formatBytes(entry.size)}
                        </span>
                        {entry.type === 'file' && (
                          <button
                            type="button"
                            onClick={() => handleDownloadFile(entry.path, entry.name)}
                            title={`Baixar ${entry.name}`}
                            aria-label={`Baixar ${entry.name}`}
                            className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/40 dark:hover:text-blue-400"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {entry.type === 'file' && !entry.isProtected && (
                          confirmDeletePath === entry.path ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteFile(entry.path)}
                                className="rounded bg-red-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-red-700"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePath(null)}
                                className="px-1.5 py-0.5 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePath(entry.path)}
                              aria-label={`Apagar ${entry.name}`}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right code / text editor */}
        <div className="flex flex-col overflow-hidden lg:col-span-7">
          {fileLoading ? (
            <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
              Lendo conteúdo do arquivo...
            </div>
          ) : selectedFile ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                    {selectedFile.relativePath}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {selectedFile.isProtected
                      ? 'Somente leitura · Extensão protegida nas Configurações'
                      : isDirty
                        ? 'Alterações não salvas'
                        : 'Sincronizado com o disco'}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadFile(
                        selectedFile.path,
                        selectedFile.relativePath.split(/[\\/]/).pop()
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar
                  </button>
                  <button
                    type="button"
                    disabled={saving || !isDirty || selectedFile.isProtected}
                    onClick={handleSaveFile}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Salvando...' : 'Salvar alterações'}
                  </button>
                </div>
              </div>

              <textarea
                value={selectedFile.content}
                readOnly={selectedFile.isProtected}
                onChange={(e) =>
                  setSelectedFile((prev) =>
                    prev ? { ...prev, content: e.target.value } : null
                  )
                }
                spellCheck={false}
                className="flex-1 resize-none bg-slate-50 p-5 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none dark:bg-[#0B0F17] dark:text-slate-100"
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileText className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-700" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Selecione um arquivo para visualizar ou editar
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Você também pode pedir ao Assistente IA para localizar, editar ou limpar arquivos automaticamente.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
