import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { FileEntry, PermissionPolicy, SearchMatch, TrashItem } from '../src/types.ts';
import {
  DEFAULT_WORKSPACE_ROOT,
  TRASH_DIR,
  appendAuditLog,
  loadPolicy,
  loadTrashItems,
  saveTrashItems,
} from './storage.ts';
import { isExtensionProtected, resolveTargetPath } from './policy.ts';

function toRelative(fullPath: string, root: string): string {
  const rel = path.relative(root, fullPath);
  return rel === '' ? '.' : rel.split(path.sep).join('/');
}

export function countAllFiles(rootDir: string, policy: PermissionPolicy): number {
  let count = 0;
  function walk(dir: string, depth: number) {
    if (depth > 8) return;
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const full = path.join(dir, item.name);
      const check = resolveTargetPath(full, policy);
      if (!check.ok) continue;
      if (item.isDirectory()) {
        walk(full, depth + 1);
      } else if (item.isFile()) {
        count += 1;
      }
    }
  }
  walk(rootDir, 0);
  return count;
}

export function listDirectory(dirPath: string): {
  currentPath: string;
  rootPath: string;
  entries: FileEntry[];
} {
  const policy = loadPolicy();
  const check = resolveTargetPath(dirPath, policy);
  if (!check.ok) {
    throw new Error(check.reason || 'Acesso negado ao diretório.');
  }

  if (!fs.existsSync(check.resolvedPath)) {
    throw new Error(`Diretório não encontrado: ${check.resolvedPath}`);
  }

  const stat = fs.statSync(check.resolvedPath);
  if (!stat.isDirectory()) {
    throw new Error(`O caminho informado não é uma pasta: ${check.resolvedPath}`);
  }

  const dirents = fs.readdirSync(check.resolvedPath, { withFileTypes: true });
  const entries: FileEntry[] = [];

  for (const dirent of dirents) {
    const full = path.join(check.resolvedPath, dirent.name);
    const itemCheck = resolveTargetPath(full, policy);
    if (!itemCheck.ok) continue;

    try {
      const itemStat = fs.statSync(full);
      const isDir = dirent.isDirectory();
      entries.push({
        name: dirent.name,
        path: full,
        relativePath: toRelative(full, check.matchedRoot),
        type: isDir ? 'directory' : 'file',
        size: isDir ? 0 : itemStat.size,
        modifiedAt: itemStat.mtime.toISOString(),
        extension: isDir ? '' : path.extname(dirent.name).toLowerCase(),
        isProtected: !isDir && isExtensionProtected(full, policy),
      });
    } catch {
      // Skip unreadable entries
    }
  }

  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    currentPath: check.resolvedPath,
    rootPath: check.matchedRoot,
    entries,
  };
}

export function readFileSafe(
  filePath: string,
  options?: { startLine?: number; endLine?: number; maxLines?: number }
): {
  path: string;
  relativePath: string;
  size: number;
  content: string;
  isProtected: boolean;
  totalLines: number;
  startLine: number;
  endLine: number;
  truncated: boolean;
} {
  const policy = loadPolicy();
  const check = resolveTargetPath(filePath, policy);
  if (!check.ok) {
    throw new Error(check.reason || 'Acesso negado ao arquivo.');
  }

  if (!fs.existsSync(check.resolvedPath)) {
    throw new Error(`Arquivo não encontrado: ${check.resolvedPath}`);
  }

  const stat = fs.statSync(check.resolvedPath);
  if (!stat.isFile()) {
    throw new Error('O caminho selecionado é um diretório, não um arquivo.');
  }

  const maxBytes = policy.limits.maxFileSizeKb * 1024;
  if (policy.scopeMode !== 'full_pc' && stat.size > maxBytes) {
    throw new Error(
      `Arquivo excede o limite de leitura (${policy.limits.maxFileSizeKb} KB). Ajuste nas Configurações.`
    );
  }

  const rawContent = fs.readFileSync(check.resolvedPath, 'utf-8');
  const lines = rawContent.split(/\r?\n/);
  const totalLines = lines.length;

  const hasRangeOptions =
    options &&
    (typeof options.startLine === 'number' ||
      typeof options.endLine === 'number' ||
      typeof options.maxLines === 'number');

  if (!hasRangeOptions) {
    return {
      path: check.resolvedPath,
      relativePath: toRelative(check.resolvedPath, check.matchedRoot),
      size: stat.size,
      content: rawContent,
      isProtected: isExtensionProtected(check.resolvedPath, policy),
      totalLines,
      startLine: 1,
      endLine: totalLines,
      truncated: false,
    };
  }

  const startLine = Math.max(1, Math.min(totalLines, Math.floor(options.startLine || 1)));
  const maxWindow = Math.max(10, Math.min(400, Math.floor(options.maxLines || 150)));
  const requestedEnd =
    typeof options.endLine === 'number' && Number.isFinite(options.endLine)
      ? Math.floor(options.endLine)
      : startLine + maxWindow - 1;
  const endLine = Math.max(startLine, Math.min(totalLines, requestedEnd, startLine + 400 - 1));

  const slicedContent = lines.slice(startLine - 1, endLine).join('\n');
  const truncated = startLine > 1 || endLine < totalLines;

  return {
    path: check.resolvedPath,
    relativePath: toRelative(check.resolvedPath, check.matchedRoot),
    size: stat.size,
    content: slicedContent,
    isProtected: isExtensionProtected(check.resolvedPath, policy),
    totalLines,
    startLine,
    endLine,
    truncated,
  };
}

export function writeFileSafe(
  filePath: string,
  content: string,
  actor: 'user' | 'agent'
): { path: string; relativePath: string; bytesWritten: number; created: boolean } {
  const policy = loadPolicy();
  const check = resolveTargetPath(filePath, policy);
  if (!check.ok) {
    appendAuditLog({
      actor,
      action: 'write_file',
      target: filePath,
      status: 'denied',
      detail: check.reason || 'Caminho não autorizado.',
    });
    throw new Error(check.reason || 'Caminho não autorizado.');
  }

  if (isExtensionProtected(check.resolvedPath, policy)) {
    const reason = `Extensão protegida nas Configurações (${path.extname(check.resolvedPath) || path.basename(check.resolvedPath)}).`;
    appendAuditLog({
      actor,
      action: 'write_file',
      target: check.resolvedPath,
      status: 'denied',
      detail: reason,
    });
    throw new Error(reason);
  }

  const byteLen = Buffer.byteLength(content, 'utf-8');
  const maxBytes = policy.limits.maxFileSizeKb * 1024;
  if (policy.scopeMode !== 'full_pc' && byteLen > maxBytes) {
    throw new Error(`Conteúdo excede o limite configurado (${policy.limits.maxFileSizeKb} KB).`);
  }

  const existed = fs.existsSync(check.resolvedPath);
  fs.mkdirSync(path.dirname(check.resolvedPath), { recursive: true });
  fs.writeFileSync(check.resolvedPath, content, 'utf-8');

  appendAuditLog({
    actor,
    action: existed ? 'edit_file' : 'create_file',
    target: check.resolvedPath,
    status: 'allowed',
    detail: `${existed ? 'Editado' : 'Criado'} (${byteLen} bytes)`,
  });

  return {
    path: check.resolvedPath,
    relativePath: toRelative(check.resolvedPath, check.matchedRoot),
    bytesWritten: byteLen,
    created: !existed,
  };
}

export function editFileReplaceSafe(
  filePath: string,
  oldText: string,
  newText: string,
  actor: 'user' | 'agent'
): { path: string; relativePath: string; replacements: number } {
  const current = readFileSafe(filePath);
  if (!oldText) {
    throw new Error('O texto original para substituição não pode ser vazio.');
  }
  if (!current.content.includes(oldText)) {
    throw new Error(`Trecho não encontrado em ${current.relativePath}.`);
  }
  const updated = current.content.replace(oldText, newText);
  writeFileSafe(current.path, updated, actor);
  return {
    path: current.path,
    relativePath: current.relativePath,
    replacements: 1,
  };
}

const MAX_TRASH_COPY_BYTES = 50 * 1024 * 1024; // 50 MB cap for automatic recovery copy

export function deleteFileSafe(
  filePath: string,
  actor: 'user' | 'agent'
): { path: string; movedToTrash: boolean; trashId?: string } {
  const policy = loadPolicy();
  const check = resolveTargetPath(filePath, policy);
  if (!check.ok) {
    appendAuditLog({
      actor,
      action: 'delete_file',
      target: filePath,
      status: 'denied',
      detail: check.reason || 'Caminho não autorizado.',
    });
    throw new Error(check.reason || 'Caminho não autorizado.');
  }

  if (isExtensionProtected(check.resolvedPath, policy)) {
    const reason = 'Arquivo protegido por extensão nas Configurações não pode ser apagado.';
    appendAuditLog({
      actor,
      action: 'delete_file',
      target: check.resolvedPath,
      status: 'denied',
      detail: reason,
    });
    throw new Error(reason);
  }

  if (!fs.existsSync(check.resolvedPath)) {
    throw new Error(`Arquivo não encontrado: ${check.resolvedPath}`);
  }

  const stat = fs.statSync(check.resolvedPath);
  if (stat.isDirectory()) {
    const children = fs.readdirSync(check.resolvedPath);
    if (children.length > 0) {
      throw new Error('Por segurança, pastas não vazias não podem ser apagadas em um único passo.');
    }
    fs.rmdirSync(check.resolvedPath);

    const id = crypto.randomUUID();
    const trashList = loadTrashItems();
    const item: TrashItem = {
      id,
      originalPath: check.resolvedPath,
      originalName: path.basename(check.resolvedPath),
      deletedAt: new Date().toISOString(),
      size: 0,
      deletedBy: actor,
      itemType: 'directory',
      recoverable: true,
      source: actor === 'agent' ? 'delete_tool' : 'files_ui',
    };
    saveTrashItems([item, ...trashList]);

    appendAuditLog({
      actor,
      action: 'delete_directory',
      target: check.resolvedPath,
      status: 'allowed',
      detail: `Pasta vazia removida e registrada na lixeira (ID: ${id.slice(0, 8)})`,
    });
    return { path: check.resolvedPath, movedToTrash: true, trashId: id };
  }

  const id = crypto.randomUUID();
  const shouldKeepCopy =
    stat.size <= MAX_TRASH_COPY_BYTES &&
    (policy.scopeMode === 'full_pc' || policy.limits.softDeleteToTrash);

  let copiedToTrash = false;
  if (shouldKeepCopy) {
    try {
      const trashTarget = path.join(TRASH_DIR, `${id}__${path.basename(check.resolvedPath)}`);
      fs.mkdirSync(TRASH_DIR, { recursive: true });
      fs.copyFileSync(check.resolvedPath, trashTarget);
      copiedToTrash = true;
    } catch {
      copiedToTrash = false;
    }
  }

  fs.unlinkSync(check.resolvedPath);

  const trashList = loadTrashItems();
  const item: TrashItem = {
    id,
    originalPath: check.resolvedPath,
    originalName: path.basename(check.resolvedPath),
    deletedAt: new Date().toISOString(),
    size: stat.size,
    deletedBy: actor,
    itemType: 'file',
    recoverable: copiedToTrash,
    source: actor === 'agent' ? 'delete_tool' : 'files_ui',
  };
  saveTrashItems([item, ...trashList]);

  appendAuditLog({
    actor,
    action: copiedToTrash ? 'soft_delete_file' : 'hard_delete_file',
    target: check.resolvedPath,
    status: 'allowed',
    detail: copiedToTrash
      ? `Movido para lixeira do app (ID: ${id.slice(0, 8)})`
      : `Removido do disco e registrado na lixeira (${stat.size > MAX_TRASH_COPY_BYTES ? 'acima de 50 MB' : 'sem cópia de recuperação'})`,
  });

  return { path: check.resolvedPath, movedToTrash: copiedToTrash, trashId: id };
}

export function restoreTrashItem(trashId: string, actor: 'user' | 'agent'): TrashItem {
  const policy = loadPolicy();
  const items = loadTrashItems();
  const idx = items.findIndex((item) => item.id === trashId);
  if (idx === -1) {
    throw new Error('Item não encontrado na lixeira.');
  }

  const item = items[idx];
  if (item.recoverable === false) {
    throw new Error('Este item está salvo apenas como registro e não possui cópia para restauração.');
  }

  const check = resolveTargetPath(item.originalPath, policy);
  if (!check.ok) {
    throw new Error(check.reason || 'Caminho de restauração não autorizado pela política atual.');
  }

  if (item.itemType === 'directory') {
    fs.mkdirSync(check.resolvedPath, { recursive: true });
  } else {
    const storedPath = path.join(TRASH_DIR, `${item.id}__${item.originalName}`);
    if (!fs.existsSync(storedPath)) {
      throw new Error('Arquivo físico da lixeira não encontrado.');
    }

    fs.mkdirSync(path.dirname(check.resolvedPath), { recursive: true });
    fs.copyFileSync(storedPath, check.resolvedPath);
    fs.unlinkSync(storedPath);
  }

  const next = items.filter((t) => t.id !== trashId);
  saveTrashItems(next);

  appendAuditLog({
    actor,
    action: 'restore_file',
    target: check.resolvedPath,
    status: 'allowed',
    detail: item.itemType === 'directory' ? 'Pasta restaurada da lixeira' : 'Restaurado da lixeira',
  });

  return item;
}

export function readTrashItemPreview(trashId: string): {
  item: TrashItem;
  content: string;
  truncated: boolean;
  binary: boolean;
} {
  const items = loadTrashItems();
  const item = items.find((t) => t.id === trashId);
  if (!item) {
    throw new Error('Item não encontrado na lixeira.');
  }
  if (item.itemType === 'directory') {
    return {
      item,
      content: 'Pasta vazia removida. Clique em "Restaurar" para recriá-la no caminho original.',
      truncated: false,
      binary: false,
    };
  }
  if (item.recoverable === false) {
    return {
      item,
      content: 'Este item foi registrado apenas no histórico da lixeira (sem cópia física salva para recuperação).',
      truncated: false,
      binary: false,
    };
  }
  const storedPath = path.join(TRASH_DIR, `${item.id}__${item.originalName}`);
  if (!fs.existsSync(storedPath)) {
    throw new Error('Arquivo físico da lixeira não encontrado.');
  }
  const stat = fs.statSync(storedPath);
  const maxPreviewBytes = 128 * 1024;
  const fd = fs.openSync(storedPath, 'r');
  try {
    const readLen = Math.min(stat.size, maxPreviewBytes);
    const buffer = Buffer.alloc(readLen);
    fs.readSync(fd, buffer, 0, readLen, 0);
    const sample = buffer.subarray(0, Math.min(readLen, 1024));
    const isBinary = sample.includes(0);
    if (isBinary) {
      return {
        item,
        content: 'Pré-visualização indisponível para arquivo binário.',
        truncated: false,
        binary: true,
      };
    }
    return {
      item,
      content: buffer.toString('utf8'),
      truncated: stat.size > maxPreviewBytes,
      binary: false,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function deleteTrashItemPermanently(trashId: string, actor: 'user' | 'agent' = 'user'): TrashItem {
  const items = loadTrashItems();
  const item = items.find((t) => t.id === trashId);
  if (!item) {
    throw new Error('Item não encontrado na lixeira.');
  }
  if (item.itemType !== 'directory') {
    const storedPath = path.join(TRASH_DIR, `${item.id}__${item.originalName}`);
    if (fs.existsSync(storedPath)) {
      fs.unlinkSync(storedPath);
    }
  }
  saveTrashItems(items.filter((t) => t.id !== trashId));
  appendAuditLog({
    actor,
    action: 'purge_trash_item',
    target: item.originalPath,
    status: 'allowed',
    detail: 'Removido permanentemente da lixeira',
  });
  return item;
}

export function emptyTrash(actor: 'user' | 'agent' = 'user'): { removed: number } {
  const items = loadTrashItems();
  for (const item of items) {
    if (item.itemType !== 'directory') {
      const storedPath = path.join(TRASH_DIR, `${item.id}__${item.originalName}`);
      try {
        if (fs.existsSync(storedPath)) {
          fs.unlinkSync(storedPath);
        }
      } catch {
        // ignore missing physical copy
      }
    }
  }
  saveTrashItems([]);
  appendAuditLog({
    actor,
    action: 'empty_trash',
    target: 'Lixeira do app',
    status: 'allowed',
    detail: `${items.length} item(ns) removido(s) permanentemente`,
  });
  return { removed: items.length };
}

export function searchFilesSafe(
  query: string,
  mode: 'name' | 'content',
  baseDir?: string,
  maxResultsLimit = 60
): SearchMatch[] {
  const policy = loadPolicy();
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];

  const rootsToScan = baseDir
    ? [resolveTargetPath(baseDir, policy)]
    : policy.allowedRoots.map((r) => resolveTargetPath(r, policy));

  const results: SearchMatch[] = [];
  const maxResults = Math.max(1, Math.min(100, Math.floor(maxResultsLimit || 60)));

  function scanDir(dir: string, root: string, depth: number) {
    if (depth > 8 || results.length >= maxResults) return;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const dirent of dirents) {
      if (results.length >= maxResults) break;
      const full = path.join(dir, dirent.name);
      const check = resolveTargetPath(full, policy);
      if (!check.ok) continue;

      if (dirent.isDirectory()) {
        if (mode === 'name' && dirent.name.toLowerCase().includes(q)) {
          results.push({
            name: dirent.name,
            path: full,
            relativePath: toRelative(full, root),
            type: 'directory',
            size: 0,
          });
        }
        scanDir(full, root, depth + 1);
      } else if (dirent.isFile()) {
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch {
          continue;
        }

        if (mode === 'name') {
          if (dirent.name.toLowerCase().includes(q)) {
            results.push({
              name: dirent.name,
              path: full,
              relativePath: toRelative(full, root),
              type: 'file',
              size,
            });
          }
        } else {
          if (policy.scopeMode !== 'full_pc' && size > policy.limits.maxFileSizeKb * 1024) continue;
          if (policy.scopeMode === 'full_pc' && size > 20 * 1024 * 1024) continue;
          try {
            const text = fs.readFileSync(full, 'utf-8');
            const lines = text.split(/\r?\n/);
            for (let i = 0; i < lines.length; i += 1) {
              if (lines[i].toLowerCase().includes(q)) {
                results.push({
                  name: dirent.name,
                  path: full,
                  relativePath: toRelative(full, root),
                  type: 'file',
                  size,
                  lineNumber: i + 1,
                  snippet: lines[i].trim().slice(0, 160),
                });
                break;
              }
            }
          } catch {
            // Skip binary/unreadable files
          }
        }
      }
    }
  }

  for (const r of rootsToScan) {
    if (r.ok && fs.existsSync(r.resolvedPath)) {
      scanDir(r.resolvedPath, r.matchedRoot || DEFAULT_WORKSPACE_ROOT, 0);
    }
  }

  return results;
}
