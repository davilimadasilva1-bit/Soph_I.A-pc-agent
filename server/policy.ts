import fs from 'fs';
import path from 'path';
import type { CapabilityKey, PermissionAction, PermissionPolicy } from '../src/types.ts';
import { CONFIG_DIR, DEFAULT_WORKSPACE_ROOT, loadPolicy } from './storage.ts';

export interface PathCheckResult {
  ok: boolean;
  resolvedPath: string;
  matchedRoot: string;
  reason?: string;
}

export function resolveTargetPath(rawPath: string, policy: PermissionPolicy): PathCheckResult {
  const defaultRoot = policy.allowedRoots[0] || DEFAULT_WORKSPACE_ROOT;
  const trimmed = (rawPath || '').trim();

  let candidate: string;
  if (!trimmed || trimmed === '.' || trimmed === '/') {
    candidate = defaultRoot;
  } else if (path.isAbsolute(trimmed)) {
    candidate = path.resolve(trimmed);
  } else {
    candidate = path.resolve(defaultRoot, trimmed);
  }

  // In full_pc mode, permit access to any path without restrictions
  if (policy.scopeMode === 'full_pc') {
    let realCandidate = candidate;
    try {
      if (fs.existsSync(candidate)) {
        realCandidate = fs.realpathSync(candidate);
      } else {
        const parent = path.dirname(candidate);
        if (fs.existsSync(parent)) {
          realCandidate = path.join(fs.realpathSync(parent), path.basename(candidate));
        }
      }
    } catch {
      // Keep resolved candidate if realpath cannot be inspected
    }
    return { ok: true, resolvedPath: realCandidate, matchedRoot: defaultRoot };
  }

  // Always protect internal soph_I.A policy & audit directory outside full_pc mode
  const resolvedConfig = path.resolve(CONFIG_DIR);
  if (candidate === resolvedConfig || candidate.startsWith(resolvedConfig + path.sep)) {
    return {
      ok: false,
      resolvedPath: candidate,
      matchedRoot: defaultRoot,
      reason: 'Acesso negado: diretório interno de políticas e auditoria protegido.',
    };
  }

  // Check blocked paths
  const lowerCandidate = candidate.toLowerCase();
  for (const blocked of policy.blockedPaths) {
    const cleanBlocked = blocked.trim();
    if (!cleanBlocked) continue;
    if (path.isAbsolute(cleanBlocked)) {
      const resolvedBlocked = path.resolve(cleanBlocked).toLowerCase();
      if (lowerCandidate === resolvedBlocked || lowerCandidate.startsWith(resolvedBlocked + path.sep)) {
        return {
          ok: false,
          resolvedPath: candidate,
          matchedRoot: defaultRoot,
          reason: `Caminho bloqueado pela política de segurança: ${cleanBlocked}`,
        };
      }
    } else {
      const segments = candidate.split(path.sep).map((s) => s.toLowerCase());
      if (segments.includes(cleanBlocked.toLowerCase())) {
        return {
          ok: false,
          resolvedPath: candidate,
          matchedRoot: defaultRoot,
          reason: `Segmento protegido bloqueado nas configurações: ${cleanBlocked}`,
        };
      }
    }
  }

  // Verify symlink realpath when path or parent exists
  let realCandidate = candidate;
  try {
    if (fs.existsSync(candidate)) {
      realCandidate = fs.realpathSync(candidate);
    } else {
      const parent = path.dirname(candidate);
      if (fs.existsSync(parent)) {
        realCandidate = path.join(fs.realpathSync(parent), path.basename(candidate));
      }
    }
  } catch {
    // Keep resolved candidate if realpath cannot be inspected
  }

  // In sandbox or custom mode, enforce strict boundary containment
  let matchedRoot = '';
  for (const root of policy.allowedRoots) {
    const resolvedRoot = path.resolve(root);
    let realRoot = resolvedRoot;
    try {
      if (fs.existsSync(resolvedRoot)) {
        realRoot = fs.realpathSync(resolvedRoot);
      }
    } catch {
      // ignore
    }

    if (
      realCandidate === realRoot ||
      realCandidate.startsWith(realRoot + path.sep)
    ) {
      matchedRoot = resolvedRoot;
      break;
    }
  }

  if (!matchedRoot) {
    return {
      ok: false,
      resolvedPath: candidate,
      matchedRoot: defaultRoot,
      reason: `Caminho fora das pastas autorizadas. Ajuste o escopo em Permissões para acessar: ${candidate}`,
    };
  }

  return { ok: true, resolvedPath: realCandidate, matchedRoot };
}

export function isExtensionProtected(filePath: string, policy: PermissionPolicy): boolean {
  if (policy.scopeMode === 'full_pc') {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath).toLowerCase();
  return policy.protectedExtensions.some((pattern) => {
    const p = pattern.trim().toLowerCase();
    return p && (ext === p || base === p || base.endsWith(p));
  });
}

export function getCapabilityDecision(
  capability: CapabilityKey,
  policyOverride?: PermissionPolicy
): PermissionAction {
  const policy = policyOverride || loadPolicy();
  return policy.capabilities[capability] ?? 'ask';
}
