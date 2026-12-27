import type { Request, Response } from 'express';
import type { ArchiveSummary, NormalizedMessage } from '@discord-archiver/shared-types';
import type { ArchiveStore } from './archiveStore.service.js';

export type ArchiveExportFormat = 'json' | 'csv' | 'html';

class ClientDisconnectedError extends Error {
  public constructor() {
    super('Client disconnected during archive export.');
    this.name = 'ClientDisconnectedError';
  }
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] ?? character
  );
}

function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

function csvCell(value: string): string {
  // Spreadsheet formula protection is intentionally conservative: inspect the
  // first non-whitespace/control character, but do not rewrite ordinary text
  // such as "-hello". This is a CSV policy, not a guarantee for every
  // spreadsheet application.
  const formulaPrefix = /^[\s\p{Cc}]*(?:[=+@]|-(?=\d|[=+@(-]|[A-Za-z_][\w.]*\s*\())/u;
  const protectedValue = formulaPrefix.test(value) ? `'${value}` : value;
  return `"${protectedValue.replace(/"/g, '""')}"`;
}

function jsonCell(value: unknown): string {
  return JSON.stringify(value);
}

function messageChannelName(summary: ArchiveSummary, message: NormalizedMessage): string {
  return summary.channels.find((channel) => channel.channelId === message.channelId)?.channelName ??
    message.channelId;
}

const INDONESIAN_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const AUTHOR_COLOR_COUNT = 12;
const IMAGE_EXTENSION_PATTERN = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
const IMAGE_CONTENT_TYPE_PATTERN = /^image\/(?:png|jpe?g|gif|webp|avif|bmp)$/i;

function formatIndonesianTimestamp(timestamp: string | null | undefined): string {
  if (!timestamp) return 'Tanggal tidak tersedia';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak valid';
  return `${INDONESIAN_DATE_FORMATTER.format(date)} WIB`;
}

function authorColorIndex(authorId: string): number {
  // FNV-1a keeps author colors stable across exports and runtimes.
  let hash = 0x811c9dc5;
  for (let index = 0; index < authorId.length; index += 1) {
    hash ^= authorId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % AUTHOR_COLOR_COUNT;
}

function authorColorClass(authorId: string): string {
  return `author-color-${authorColorIndex(authorId)}`;
}

function isImageUrl(value: string): boolean {
  try {
    return IMAGE_EXTENSION_PATTERN.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

function isImageAttachment(attachment: NormalizedMessage['attachments'][number]): boolean {
  const contentType = attachment.contentType?.split(';')[0]?.trim();
  if (contentType && IMAGE_CONTENT_TYPE_PATTERN.test(contentType)) return true;
  if (isImageUrl(attachment.url)) return true;
  return IMAGE_EXTENSION_PATTERN.test(attachment.filename);
}

function imageUrlKey(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

function renderImagePreview(url: string, alt: string): string {
  const safeUrlValue = escapeHtml(url);
  const safeAlt = escapeHtml(alt);
  return `<figure class="image-preview"><a href="${safeUrlValue}" target="_blank" rel="noopener noreferrer"><img src="${safeUrlValue}" alt="${safeAlt}" loading="lazy" referrerpolicy="no-referrer"></a><figcaption><a href="${safeUrlValue}" target="_blank" rel="noopener noreferrer">${safeUrlValue}</a></figcaption></figure>`;
}

function safeFilenameBase(guildName: string, archiveId: string): string {
  const safeGuildName = guildName
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, '_')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80);
  return safeGuildName || `archive-${archiveId}`;
}

function safeFilename(guildName: string, archiveId: string, format: ArchiveExportFormat): string {
  return `${safeFilenameBase(guildName, archiveId)}.${format}`;
}

function asciiFilename(filename: string): string {
  // Keep the legacy filename parameter ASCII-only. The RFC 5987 parameter
  // below carries the original Unicode-safe filename.
  return filename.replace(/[^\x20-\x7e]/g, '_');
}

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function contentDispositionFilename(filename: string): string {
  const fallback = asciiFilename(filename);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeRFC5987(filename)}`;
}

function isDisconnected(req: Request, res: Response): boolean {
  return req.aborted || (!req.complete && req.destroyed) || res.destroyed;
}

async function writeChunk(req: Request, res: Response, chunk: string): Promise<void> {
  if (isDisconnected(req, res)) throw new ClientDisconnectedError();
  if (res.write(chunk)) return;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      req.off('aborted', onAborted);
      req.off('close', onRequestClose);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new ClientDisconnectedError());
    };
    const onAborted = () => {
      cleanup();
      reject(new ClientDisconnectedError());
    };
    const onRequestClose = () => {
      // IncomingMessage emits close after a normal request has been fully
      // received as well. Only treat an incomplete request as an abort.
      if (!req.complete) {
        cleanup();
        reject(new ClientDisconnectedError());
      }
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
    req.once('aborted', onAborted);
    req.once('close', onRequestClose);
  });
}

function filteredSummary(summary: ArchiveSummary, channelId?: string): ArchiveSummary {
  if (!channelId) return summary;
  const channel = summary.channels.find((item) => item.channelId === channelId);
  if (!channel) {
    throw new Error('Channel metadata is missing from archive.');
  }
  return {
    ...summary,
    messageCount: channel.messageCount,
    channelCount: 1,
    channels: [channel],
  };
}

export class ArchiveExportService {
  public constructor(private readonly archiveStore: ArchiveStore) {}

  public async writeExport(
    format: ArchiveExportFormat,
    archiveId: string,
    channelId: string | undefined,
    req: Request,
    res: Response,
    order: 'asc' | 'desc' = 'desc'
  ): Promise<void> {
    const summary = filteredSummary(this.archiveStore.getSummary(archiveId), channelId);
    const messages = this.archiveStore.iterateMessagesForExport(archiveId, channelId, order);
    const filename = safeFilename(summary.guildName, archiveId, format);

    res.status(200);
    res.setHeader(
      'Content-Type',
      format === 'json'
        ? 'application/json; charset=utf-8'
        : format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'text/html; charset=utf-8'
    );
    res.setHeader('Content-Disposition', contentDispositionFilename(filename));
    res.setHeader('Cache-Control', 'no-store');

    if (format === 'json') {
      await this.writeJson(summary, messages, req, res);
    } else if (format === 'csv') {
      await this.writeCsv(summary, messages, req, res);
    } else {
      await this.writeHtml(summary, messages, req, res);
    }
    if (!isDisconnected(req, res)) res.end();
  }

  private async writeJson(
    summary: ArchiveSummary,
    messages: Iterable<NormalizedMessage>,
    req: Request,
    res: Response
  ): Promise<void> {
    const metadata = JSON.stringify(summary);
    await writeChunk(req, res, `${metadata.slice(0, -1)},"messages":[`);
    let first = true;
    for (const message of messages) {
      await writeChunk(req, res, `${first ? '' : ','}${jsonCell(message)}`);
      first = false;
    }
    await writeChunk(req, res, ']}');
  }

  private async writeCsv(
    summary: ArchiveSummary,
    messages: Iterable<NormalizedMessage>,
    req: Request,
    res: Response
  ): Promise<void> {
    await writeChunk(
      req,
      res,
      '\uFEFFGuild ID,Channel ID,Channel Name,Message ID,Author ID,Author Name,Timestamp,Content,Reply Reference,Attachments,Embeds,Reactions\r\n'
    );
    for (const message of messages) {
      const values = [
        message.guildId,
        message.channelId,
        messageChannelName(summary, message),
        message.id,
        message.author.id,
        message.author.displayName ?? message.author.username,
        message.timestamp,
        message.content,
        jsonCell(message.reference),
        jsonCell(message.attachments),
        jsonCell(message.embeds),
        jsonCell(message.reactions),
      ];
      await writeChunk(req, res, `${values.map(csvCell).join(',')}\r\n`);
    }
  }

  private async writeHtml(
    summary: ArchiveSummary,
    messages: Iterable<NormalizedMessage>,
    req: Request,
    res: Response
  ): Promise<void> {
    const exportedAt = escapeHtml(formatIndonesianTimestamp(summary.updatedAt));
    const channels = summary.channels
      .map(
        (channel) =>
          `<span class="channel-chip">#${escapeHtml(channel.channelName)} <span class="channel-count">${channel.messageCount}</span></span>`
      )
      .join('');
    const channelLabel = summary.channels.length === 1 ? 'Channel' : 'Channels';
    const channelMetadata = channels || '<span class="empty">No channel metadata</span>';
    const styles = [
      ':root{color-scheme:dark light}',
      'body{margin:0;background:#0f172a;color:#e2e8f0;font:14px system-ui,sans-serif}',
      '.container{max-width:960px;margin:auto;padding:24px}',
      '.export-header{margin-bottom:20px}',
      '.export-header h1{margin:0 0 12px}',
      '.export-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 16px;margin:0}',
      '.export-meta div{min-width:0}',
      '.export-meta dt{color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.04em}',
      '.export-meta dd{margin:2px 0 0;overflow-wrap:anywhere}',
      '.channels{display:flex;flex-wrap:wrap;gap:6px}',
      '.channel-chip{border:1px solid #334155;border-radius:999px;padding:2px 8px;font-size:12px}',
      '.channel-count{color:#94a3b8}',
      '.message{margin:12px 0;padding:14px;border:1px solid #334155;border-radius:10px;background:#111827}',
      '.meta{display:flex;justify-content:space-between;gap:16px;color:#94a3b8;font-size:12px}',
      '.author{font-weight:600}',
      '.author-color-0{color:#93c5fd}.author-color-1{color:#fca5a5}.author-color-2{color:#86efac}.author-color-3{color:#fcd34d}.author-color-4{color:#c4b5fd}.author-color-5{color:#f9a8d4}.author-color-6{color:#67e8f9}.author-color-7{color:#fdba74}.author-color-8{color:#a3e635}.author-color-9{color:#d8b4fe}.author-color-10{color:#5eead4}.author-color-11{color:#fda4af}',
      '.author span{color:#94a3b8;font-weight:400}',
      '.content{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px}',
      '.reply,.embed{border-left:3px solid #38bdf8;padding-left:10px;margin-top:10px;color:#bae6fd}',
      '.embed{border-color:#f59e0b;color:#fde68a}',
      '.attachments,.reactions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
      '.chip{border:1px solid #475569;border-radius:6px;padding:4px 8px;color:#bae6fd}',
      '.images{display:grid;gap:10px;margin-top:10px}',
      '.image-preview{margin:0;padding:8px;border:1px solid #334155;border-radius:8px;background:#0f172a}',
      '.image-preview img{display:block;max-width:100%;height:auto;border-radius:4px}',
      '.image-preview figcaption{margin-top:6px;font-size:12px;overflow-wrap:anywhere}',
      'a{color:#7dd3fc}',
      '.empty{color:#94a3b8}',
      '@media (prefers-color-scheme: light){body{background:#f8fafc;color:#0f172a}.message,.image-preview{background:#fff;border-color:#cbd5e1}.export-meta dt,.meta,.author span,.channel-count,.empty{color:#475569}.channel-chip,.chip{border-color:#cbd5e1}.chip,.reply{color:#0369a1}.embed{color:#92400e}.author-color-0{color:#1d4ed8}.author-color-1{color:#b91c1c}.author-color-2{color:#15803d}.author-color-3{color:#a16207}.author-color-4{color:#6d28d9}.author-color-5{color:#be185d}.author-color-6{color:#0e7490}.author-color-7{color:#c2410c}.author-color-8{color:#4d7c0f}.author-color-9{color:#7e22ce}.author-color-10{color:#0f766e}.author-color-11{color:#be123c}a{color:#0369a1}}',
    ].join('');

    await writeChunk(
      req,
      res,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(summary.guildName)} archive</title><style>${styles}</style></head><body><main class="container"><header class="export-header"><h1>${escapeHtml(summary.guildName)}</h1><dl class="export-meta"><div><dt>Server</dt><dd>${escapeHtml(summary.guildName)}</dd></div><div><dt>${channelLabel}</dt><dd class="channels">${channelMetadata}</dd></div><div><dt>Messages</dt><dd>${summary.messageCount}</dd></div><div><dt>Exported</dt><dd><time datetime="${escapeHtml(summary.updatedAt)}">${exportedAt}</time></dd></div></dl></header>`
    );

    let count = 0;
    for (const message of messages) {
      count += 1;
      const author = escapeHtml(message.author.displayName ?? message.author.username);
      const username = escapeHtml(message.author.username);
      const authorClass = authorColorClass(message.author.id);
      const content = escapeHtml(message.content || '(empty text content)');
      const timestamp = typeof message.timestamp === 'string' ? message.timestamp : '';
      const reply = message.reference?.messageId
        ? `<div class="reply">Reply to message ${escapeHtml(message.reference.messageId)}</div>`
        : '';

      const previews: Array<{ url: string; alt: string }> = [];
      const seenImageUrls = new Set<string>();
      const addPreview = (url: string, alt: string) => {
        const key = imageUrlKey(url);
        if (seenImageUrls.has(key)) return false;
        seenImageUrls.add(key);
        previews.push({ url, alt });
        return true;
      };

      const attachmentChips: string[] = [];
      for (const attachment of message.attachments) {
        const url = safeUrl(attachment.url);
        if (url && isImageAttachment(attachment)) {
          addPreview(url, attachment.filename || 'Image attachment');
        } else if (url) {
          attachmentChips.push(
            `<a class="chip" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(attachment.filename)}</a>`
          );
        } else {
          attachmentChips.push(`<span class="chip">${escapeHtml(attachment.filename)}</span>`);
        }
      }

      const embeds = message.embeds
        .map((embed) => {
          const url = safeUrl(embed.url);
          const embedIsImage = Boolean(url && isImageUrl(url));
          if (url && embedIsImage) {
            addPreview(url, embed.title || 'Embed image');
          }
          return `<div class="embed">${embed.title ? `<strong>${escapeHtml(embed.title)}</strong>` : ''}${embed.description ? `<div>${escapeHtml(embed.description)}</div>` : ''}${url && !embedIsImage ? `<div><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a></div>` : ''}</div>`;
        })
        .join('');

      const attachments = attachmentChips.join('');
      const images = previews.map((preview) => renderImagePreview(preview.url, preview.alt)).join('');
      const reactions = message.reactions
        .map((reaction) => `<span class="chip">${escapeHtml(reaction.emoji)} ${reaction.count}</span>`)
        .join('');
      await writeChunk(
        req,
        res,
        `<article class="message"><div class="meta"><span class="author ${authorClass}">${author} <span>@${username}</span></span><time datetime="${escapeHtml(timestamp)}">${escapeHtml(formatIndonesianTimestamp(timestamp))}</time></div>${reply}<div class="content">${content}</div>${embeds ? `<div>${embeds}</div>` : ''}${images ? `<div class="images">${images}</div>` : ''}${attachments ? `<div class="attachments">${attachments}</div>` : ''}${reactions ? `<div class="reactions">${reactions}</div>` : ''}</article>`
      );
    }
    if (count === 0) await writeChunk(req, res, '<p class="empty">No messages in this export.</p>');
    await writeChunk(req, res, '</main></body></html>');
  }
}

export function isClientDisconnectedError(error: unknown): boolean {
  return error instanceof ClientDisconnectedError;
}
