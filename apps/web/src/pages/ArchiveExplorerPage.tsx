import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  Reply,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { ArchiveChannelStats, NormalizedMessage } from '@discord-archiver/shared-types';
import { useArchiveStore } from '../stores/archive.store';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : format(date, 'PPpp');
}

function ChannelList({
  channels,
  selectedChannelId,
  onSelect,
}: {
  channels: ArchiveChannelStats[];
  selectedChannelId: string | null;
  onSelect: (channelId: string | null) => void;
}) {
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => onSelect(null)}
        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
          selectedChannelId === null ? 'bg-sky-500/15 text-sky-200' : 'text-slate-300 hover:bg-slate-800/70'
        }`}
      >
        <span className="flex items-center gap-2">
          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
          All channels
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          {channels.reduce((total, channel) => total + channel.messageCount, 0)}
        </span>
      </button>
      {channels.length === 0 ? (
        <p className="px-3 py-2 text-xs text-slate-500">No channels were stored in this archive.</p>
      ) : (
        channels.map((channel) => (
          <button
            type="button"
            key={channel.channelId}
            onClick={() => onSelect(channel.channelId)}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
              selectedChannelId === channel.channelId
                ? 'bg-sky-500/15 text-sky-200'
                : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            <span className="min-w-0 truncate">
              #{channel.channelName}
              {channel.categoryName && (
                <span className="ml-2 text-[10px] text-slate-500">· {channel.categoryName}</span>
              )}
            </span>
            <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">
              {channel.messageCount}
            </span>
          </button>
        ))
      )}
    </div>
  );
}

function MessageCard({ message }: { message: NormalizedMessage }) {
  return (
    <article className="rounded-lg border border-slate-800/70 bg-slate-950/40 p-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-100">
            {message.author.displayName ?? message.author.username}
          </span>
          <span className="text-[11px] text-slate-500">@{message.author.username}</span>
          {message.author.isBot && <Badge variant="info">BOT</Badge>}
        </div>
        <time dateTime={message.timestamp} className="font-mono text-[11px] text-slate-500">
          {formatTimestamp(message.timestamp)}
        </time>
      </header>

      {message.reference?.messageId && (
        <div className="mt-2 flex items-center gap-1.5 border-l-2 border-sky-500/50 pl-2 text-[11px] text-sky-300">
          <Reply className="h-3 w-3" aria-hidden="true" />
          Reply to message {message.reference.messageId}
        </div>
      )}

      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-200">
        {message.content || <em className="text-slate-500">(empty text content)</em>}
      </p>

      {message.embeds.length > 0 && (
        <div className="mt-3 space-y-2">
          {message.embeds.map((embed, index) => (
            <div key={`${message.id}-embed-${index}`} className="border-l-2 border-amber-500/60 pl-3 text-xs">
              {embed.title && <p className="font-medium text-amber-200">{embed.title}</p>}
              {embed.description && <p className="mt-1 whitespace-pre-wrap text-slate-300">{embed.description}</p>}
              {embed.url && (
                <a className="mt-1 block truncate text-sky-400 hover:underline" href={embed.url} target="_blank" rel="noreferrer">
                  {embed.url}
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {message.attachments.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {message.attachments.map((attachment) => (
            <a
              key={attachment.id}
              href={attachment.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-700 px-2 py-1 text-xs text-sky-300 hover:bg-slate-800"
            >
              <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{attachment.filename}</span>
            </a>
          ))}
        </div>
      )}

      {message.reactions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {message.reactions.map((reaction, index) => (
            <Badge key={`${message.id}-reaction-${index}`} variant="neutral">
              {reaction.emoji} {reaction.count}
            </Badge>
          ))}
        </div>
      )}
    </article>
  );
}

export function ArchiveExplorerPage() {
  const {
    archives,
    isLoadingArchives,
    archivesError,
    archiveSummary,
    archivePage,
    isLoadingPage,
    extractionError,
    exportingFormat,
    exportError,
    loadArchives,
    loadArchivePage,
    clearArchiveDetail,
    exportArchive,
  } = useArchiveStore();
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [afterDate, setAfterDate] = useState('');
  const [beforeDate, setBeforeDate] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [exportScope, setExportScope] = useState<'archive' | 'channel'>('archive');

  useEffect(() => {
    void loadArchives();
  }, [loadArchives]);

  const selectedChannel = useMemo(
    () => archiveSummary?.channels.find((channel) => channel.channelId === selectedChannelId),
    [archiveSummary, selectedChannelId]
  );

  function openArchive(archiveId: string) {
    setSelectedArchiveId(archiveId);
    setSelectedChannelId(null);
    setSearchQuery('');
    setAuthorId('');
    setAfterDate('');
    setBeforeDate('');
    setSortOrder('desc');
    setExportScope('archive');
    void loadArchivePage(archiveId, 0, 50, undefined, 'desc', { resetDetail: true, filters: {} });
  }

  function selectChannel(channelId: string | null) {
    if (!selectedArchiveId) return;
    setSelectedChannelId(channelId);
    setSearchQuery('');
    setAuthorId('');
    setAfterDate('');
    setBeforeDate('');
    setExportScope(channelId ? 'channel' : 'archive');
    void loadArchivePage(selectedArchiveId, 0, 50, channelId ?? undefined, sortOrder, {
      resetDetail: true,
      filters: {},
    });
  }

  function applyFilters() {
    if (!selectedArchiveId || !selectedChannelId) return;
    void loadArchivePage(selectedArchiveId, 0, 50, selectedChannelId, sortOrder, {
      resetDetail: true,
      filters: {
        search: searchQuery.trim() || undefined,
        authorId: authorId.trim() || undefined,
        afterDate: afterDate || undefined,
        beforeDate: beforeDate || undefined,
      },
    });
  }

  function clearFilters() {
    if (!selectedArchiveId || !selectedChannelId) return;
    setSearchQuery('');
    setAuthorId('');
    setAfterDate('');
    setBeforeDate('');
    setExportScope('archive');
    void loadArchivePage(selectedArchiveId, 0, 50, selectedChannelId, sortOrder, {
      resetDetail: true,
      filters: {},
    });
  }

  function changeSortOrder(nextOrder: 'asc' | 'desc') {
    if (!selectedArchiveId || nextOrder === sortOrder) return;
    setSortOrder(nextOrder);
    void loadArchivePage(
      selectedArchiveId,
      0,
      archivePage?.limit ?? 50,
      selectedChannelId ?? undefined,
      nextOrder
    );
  }

  function loadPage(offset: number) {
    if (!selectedArchiveId) return;
    void loadArchivePage(
      selectedArchiveId,
      offset,
      archivePage?.limit ?? 50,
      selectedChannelId ?? undefined,
      sortOrder
    );
  }

  if (!selectedArchiveId) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-100">Archive Explorer</h2>
          <p className="text-sm text-slate-400">Browse temporary archives owned by this local session.</p>
        </div>
        {archivesError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            {archivesError}
          </div>
        )}
        <Card>
          <CardContent className="p-5">
            {isLoadingArchives ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading archives…
              </div>
            ) : archives.length === 0 ? (
              <div className="py-8 text-center">
                <FileText className="mx-auto h-8 w-8 text-slate-600" aria-hidden="true" />
                <p className="mt-3 text-sm text-slate-300">No archives available.</p>
                <p className="mt-1 text-xs text-slate-500">Run an extraction first, then return here.</p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {archives.map((archive) => (
                  <button
                    key={archive.archiveId}
                    type="button"
                    onClick={() => openArchive(archive.archiveId)}
                    className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 text-left transition-colors hover:border-sky-500/50 hover:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-100">{archive.guildName}</p>
                        <p className="mt-1 text-xs text-slate-500">Created {formatTimestamp(archive.createdAt)}</p>
                      </div>
                      <Badge variant="info">Open</Badge>
                    </div>
                    <div className="mt-4 flex gap-4 text-xs text-slate-400">
                      <span>{archive.channelCount} channels</span>
                      <span>{archive.messageCount} messages</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          onClick={() => {
            clearArchiveDetail();
            setSelectedArchiveId(null);
            setSelectedChannelId(null);
            setSearchQuery('');
            setAuthorId('');
            setAfterDate('');
            setBeforeDate('');
            setSortOrder('desc');
            setExportScope('archive');
          }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Archives
        </Button>
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-100">
            {archiveSummary?.guildName ?? 'Archive'}
          </h2>
          <p className="text-xs text-slate-400">
            {archiveSummary ? `${archiveSummary.messageCount} messages · ${archiveSummary.channelCount} channels` : 'Loading archive…'}
          </p>
        </div>
      </div>

      {extractionError && !archiveSummary && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {extractionError}
        </div>
      )}
      {exportError && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {exportError}
        </div>
      )}

      {!archiveSummary || !archivePage ? (
        <Card>
          <CardContent className="flex items-center gap-2 p-5 text-xs text-slate-400">
            {isLoadingPage ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
            {isLoadingPage ? 'Loading archive…' : 'Archive could not be loaded.'}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Channels</CardTitle>
              <CardDescription>Select a channel to narrow the conversation.</CardDescription>
            </CardHeader>
            <CardContent>
              <ChannelList
                channels={archiveSummary.channels}
                selectedChannelId={selectedChannelId}
                onSelect={selectChannel}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{selectedChannel ? `#${selectedChannel.channelName}` : 'All channels'}</CardTitle>
              <CardDescription>
                {archivePage.totalCount} message{archivePage.totalCount === 1 ? '' : 's'} ·{' '}
                {sortOrder === 'desc' ? 'newest first' : 'oldest first'}
              </CardDescription>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="text-xs text-slate-400">
                  <span className="sr-only">Sort order</span>
                  <select
                    aria-label="Sort order"
                    value={sortOrder}
                    onChange={(event) => changeSortOrder(event.target.value as 'asc' | 'desc')}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="desc">Newest first</option>
                    <option value="asc">Oldest first</option>
                  </select>
                </label>
                <label className="text-xs text-slate-400">
                  <span className="sr-only">Export scope</span>
                  <select
                    aria-label="Export scope"
                    value={exportScope}
                    disabled={!selectedChannelId || exportingFormat !== null}
                    onChange={(event) =>
                      setExportScope(event.target.value as 'archive' | 'channel')
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="archive">Entire archive</option>
                    <option value="channel">Selected channel</option>
                  </select>
                </label>
                {(['json', 'csv', 'html'] as const).map((format) => (
                  <Button
                    key={format}
                    variant="outline"
                    disabled={exportingFormat !== null}
                    onClick={() =>
                      void exportArchive(
                        format,
                        exportScope === 'channel' ? selectedChannelId ?? undefined : undefined,
                        sortOrder
                      )
                    }
                  >
                    {exportingFormat === format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                    Export {format.toUpperCase()}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {selectedChannelId && (
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3">
                  <div className="mb-3 flex items-center gap-2">
                    <Search className="h-4 w-4 text-sky-400" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-medium text-slate-200">Search and filters</p>
                      <p className="text-[11px] text-slate-500">Applies only to the selected channel.</p>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-xs text-slate-300">
                      <span>Message content</span>
                      <input
                        aria-label="Message content search"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder="Search message text"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600"
                      />
                    </label>
                    <label className="space-y-1 text-xs text-slate-300">
                      <span>Author ID</span>
                      <input
                        aria-label="Author ID filter"
                        value={authorId}
                        onChange={(event) => setAuthorId(event.target.value)}
                        placeholder="Discord author ID"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600"
                      />
                    </label>
                    <label className="space-y-1 text-xs text-slate-300">
                      <span>From date (UTC, inclusive)</span>
                      <input
                        aria-label="Filter start date"
                        type="date"
                        value={afterDate}
                        onChange={(event) => setAfterDate(event.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                      />
                    </label>
                    <label className="space-y-1 text-xs text-slate-300">
                      <span>To date (UTC, inclusive)</span>
                      <input
                        aria-label="Filter end date"
                        type="date"
                        value={beforeDate}
                        onChange={(event) => setBeforeDate(event.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={applyFilters}>
                      <Search className="h-3.5 w-3.5" aria-hidden="true" /> Apply filters
                    </Button>
                    <Button variant="outline" onClick={clearFilters}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Clear filters
                    </Button>
                  </div>
                </div>
              )}
              {isLoadingPage ? (
                <div className="flex items-center gap-2 py-8 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading messages…
                </div>
              ) : archivePage.messages.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  {selectedChannelId && (searchQuery.trim() || authorId.trim() || afterDate || beforeDate)
                    ? 'No messages match the current filters.'
                    : 'This archive has no messages for the selected channel.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {archivePage.messages.map((message) => <MessageCard key={message.id} message={message} />)}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-500">
                <span>
                  {archivePage.totalCount === 0 ? '0' : `${archivePage.offset + 1}–${Math.min(archivePage.offset + archivePage.messages.length, archivePage.totalCount)}`} of {archivePage.totalCount}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" disabled={archivePage.offset === 0 || isLoadingPage} onClick={() => loadPage(Math.max(0, archivePage.offset - archivePage.limit))}>
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Previous
                  </Button>
                  <Button variant="outline" disabled={!archivePage.hasMore || isLoadingPage} onClick={() => loadPage(archivePage.offset + archivePage.limit)}>
                    Next <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
