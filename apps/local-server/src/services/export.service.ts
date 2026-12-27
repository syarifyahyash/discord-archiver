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

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toISOString();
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
    res: Response
  ): Promise<void> {
    const summary = filteredSummary(this.archiveStore.getSummary(archiveId), channelId);
    const messages = this.archiveStore.iterateMessagesForExport(archiveId, channelId);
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
    await writeChunk(
      req,
      res,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(summary.guildName)} archive</title><style>body{margin:0;background:#0f172a;color:#e2e8f0;font:14px system-ui,sans-serif}.container{max-width:960px;margin:auto;padding:24px}.message{margin:12px 0;padding:14px;border:1px solid #334155;border-radius:10px;background:#111827}.meta{display:flex;justify-content:space-between;gap:16px;color:#94a3b8;font-size:12px}.author{color:#f8fafc;font-weight:600}.content{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px}.reply,.embed{border-left:3px solid #38bdf8;padding-left:10px;margin-top:10px;color:#bae6fd}.embed{border-color:#f59e0b;color:#fde68a}.attachments,.reactions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.chip{border:1px solid #475569;border-radius:6px;padding:4px 8px;color:#bae6fd}.empty{color:#94a3b8}</style></head><body><main class="container"><h1>${escapeHtml(summary.guildName)}</h1><p>${summary.messageCount} message(s) · exported ${escapeHtml(summary.updatedAt)}</p>`
    );

    let count = 0;
    for (const message of messages) {
      count += 1;
      const author = escapeHtml(message.author.displayName ?? message.author.username);
      const username = escapeHtml(message.author.username);
      const content = escapeHtml(message.content || '(empty text content)');
      const reply = message.reference?.messageId
        ? `<div class="reply">Reply to message ${escapeHtml(message.reference.messageId)}</div>`
        : '';
      const embeds = message.embeds
        .map((embed) => {
          const url = safeUrl(embed.url);
          return `<div class="embed">${embed.title ? `<strong>${escapeHtml(embed.title)}</strong>` : ''}${embed.description ? `<div>${escapeHtml(embed.description)}</div>` : ''}${url ? `<div><a href="${escapeHtml(url)}" rel="noreferrer">${escapeHtml(url)}</a></div>` : ''}</div>`;
        })
        .join('');
      const attachments = message.attachments
        .map((attachment) => {
          const url = safeUrl(attachment.url);
          return url
            ? `<a class="chip" href="${escapeHtml(url)}" rel="noreferrer">${escapeHtml(attachment.filename)}</a>`
            : `<span class="chip">${escapeHtml(attachment.filename)}</span>`;
        })
        .join('');
      const reactions = message.reactions
        .map((reaction) => `<span class="chip">${escapeHtml(reaction.emoji)} ${reaction.count}</span>`)
        .join('');
      await writeChunk(
        req,
        res,
        `<article class="message"><div class="meta"><span class="author">${author} <span>@${username}</span></span><time datetime="${escapeHtml(message.timestamp)}">${escapeHtml(formatTimestamp(message.timestamp))}</time></div>${reply}<div class="content">${content}</div>${embeds ? `<div>${embeds}</div>` : ''}${attachments ? `<div class="attachments">${attachments}</div>` : ''}${reactions ? `<div class="reactions">${reactions}</div>` : ''}</article>`
      );
    }
    if (count === 0) await writeChunk(req, res, '<p class="empty">No messages in this export.</p>');
    await writeChunk(req, res, '</main></body></html>');
  }
}

export function isClientDisconnectedError(error: unknown): boolean {
  return error instanceof ClientDisconnectedError;
}
