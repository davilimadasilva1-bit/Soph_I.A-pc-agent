import dns from 'dns/promises';
import net from 'net';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80')
  );
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL inválida. Informe uma URL completa começando com https:// ou http://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas protocolos http:// e https:// são suportados.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1'
  ) {
    throw new Error('Por segurança, o navegador leve bloqueia endereços locais/privados.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Por segurança, endereços IP privados ou loopback estão bloqueados.');
    }
    return parsed;
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (resolved.some((r) => isPrivateIp(r.address))) {
      throw new Error('Destino resolve para IP privado ou interno bloqueado.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('bloqueado')) {
      throw err;
    }
  }

  return parsed;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPageSnapshot(html: string, baseUrl: string, maxChars: number) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).trim() : '';

  // Remove noisy non-content tags before extracting readable text
  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Extract structured blocks (headings, paragraphs, list items) for accessibility-like snapshot
  const withBreaks = cleanedHtml
    .replace(/<(h[1-6]|p|li|tr|div|section|article|br)[^>]*>/gi, '\n')
    .replace(/<\/(h[1-6]|p|li|tr|div|section|article)>/gi, '\n');

  const rawText = decodeHtmlEntities(withBreaks.replace(/<[^>]+>/g, ' '));
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  // Deduplicate adjacent identical lines
  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }

  const joined = deduped.join('\n');
  const cappedLimit = Math.max(400, Math.min(8000, Math.floor(maxChars || 3500)));
  const truncated = joined.length > cappedLimit;
  const textSnapshot = truncated ? `${joined.slice(0, cappedLimit)}\n...(conteúdo truncado)` : joined;

  // Extract clean links
  const links: Array<{ text: string; url: string }> = [];
  const seenUrls = new Set<string>();
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(cleanedHtml)) !== null && links.length < 40) {
    const href = decodeHtmlEntities(match[1]).trim();
    if (!href || href.startsWith('#') || /^javascript:/i.test(href) || /^mailto:/i.test(href)) {
      continue;
    }
    try {
      const absUrl = new URL(href, baseUrl).toString();
      if (seenUrls.has(absUrl)) continue;
      seenUrls.add(absUrl);
      const label = stripTags(match[2]).slice(0, 80);
      if (label) {
        links.push({ text: label, url: absUrl });
      }
    } catch {
      // ignore invalid URLs
    }
  }

  return { title, description, textSnapshot, truncated, links };
}

export async function fetchWebSnapshot(url: string, maxChars = 3500) {
  const safeUrl = await assertSafePublicUrl(url);
  const res = await fetch(safeUrl.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; soph_I.A-DesktopAgent/1.0)',
      Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao acessar ${safeUrl.toString()}`);
  }

  const contentType = res.headers.get('content-type') || '';
  const rawBody = (await res.text()).slice(0, 1_500_000);

  if (contentType.includes('application/json') || contentType.includes('text/plain')) {
    const cap = Math.max(400, Math.min(8000, Math.floor(maxChars || 3500)));
    return {
      url: safeUrl.toString(),
      finalUrl: res.url,
      status: res.status,
      contentType,
      truncated: rawBody.length > cap,
      textSnapshot: rawBody.slice(0, cap),
      links: [],
    };
  }

  const snapshot = extractPageSnapshot(rawBody, res.url || safeUrl.toString(), maxChars);
  return {
    url: safeUrl.toString(),
    finalUrl: res.url,
    status: res.status,
    title: snapshot.title,
    description: snapshot.description,
    truncated: snapshot.truncated,
    textSnapshot: snapshot.textSnapshot,
    links: snapshot.links.slice(0, 15),
  };
}

export async function extractWebLinks(url: string, filter?: string, maxLinks = 25) {
  const safeUrl = await assertSafePublicUrl(url);
  const res = await fetch(safeUrl.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; soph_I.A-DesktopAgent/1.0)',
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao acessar ${safeUrl.toString()}`);
  }

  const rawBody = (await res.text()).slice(0, 1_500_000);
  const snapshot = extractPageSnapshot(rawBody, res.url || safeUrl.toString(), 500);
  const q = (filter || '').trim().toLowerCase();
  const cap = Math.max(1, Math.min(40, Math.floor(maxLinks || 25)));
  const filtered = snapshot.links.filter((l) =>
    q ? l.text.toLowerCase().includes(q) || l.url.toLowerCase().includes(q) : true
  );

  return {
    url: res.url || safeUrl.toString(),
    title: snapshot.title,
    totalMatched: filtered.length,
    links: filtered.slice(0, cap),
  };
}
