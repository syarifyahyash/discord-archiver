import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle,
  Archive,
  Loader2,
  Paperclip,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import type { ExtractionMode } from '@discord-archiver/shared-types';
import { useDiscordStore } from '../stores/discord.store';
import { useArchiveStore } from '../stores/archive.store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';

export function ArchivePage() {
  const { status, guilds, refreshStatus } = useDiscordStore();
  const {
    channelsByGuild,
    loadingChannelsGuildId,
    activeJob,
    archiveSummary,
    archivePage,
    isStarting,
    isCancelling,
    isLoadingPage,
    extractionError,
    loadGuildChannels,
    startExtraction,
    pollJobStatus,
    cancelExtraction,
    loadArchivePage,
    removeArchive,
  } = useArchiveStore();

  const [selectedGuildId, setSelectedGuildId] = useState<string>('');
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [includeThreads, setIncludeThreads] = useState(true);
  const [mode, setMode] = useState<ExtractionMode>('limit');
  const [limitPerChannel, setLimitPerChannel] = useState<number>(100);
  const [afterDate, setAfterDate] = useState<string>('');
  const [beforeDate, setBeforeDate] = useState<string>('');

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!selectedGuildId && guilds.length > 0) {
      const firstId = guilds[0]!.id;
      setSelectedGuildId(firstId);
      void loadGuildChannels(firstId);
    }
  }, [guilds, selectedGuildId, loadGuildChannels]);

  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'running' && activeJob.status !== 'queued')) {
      return;
    }
    const timer = setInterval(() => {
      void pollJobStatus();
    }, 1000);
    return () => clearInterval(timer);
  }, [activeJob, pollJobStatus]);

  const channelsResponse = selectedGuildId ? channelsByGuild[selectedGuildId] : undefined;
  const accessibleChannels = useMemo(
    () =>
      (channelsResponse?.channels ?? []).filter(
        (ch) => ch.permissions.isAccessible && ch.permissions.supportsHistory
      ),
    [channelsResponse]
  );

  const isRunning = activeJob?.status === 'running' || activeJob?.status === 'queued';

  function handleGuildChange(guildId: string) {
    setSelectedGuildId(guildId);
    setSelectedChannelIds([]);
    if (guildId) {
      void loadGuildChannels(guildId);
    }
  }

  function toggleChannel(channelId: string) {
    setSelectedChannelIds((prev) =>
      prev.includes(channelId) ? prev.filter((id) => id !== channelId) : [...prev, channelId]
    );
  }

  async function handleStart() {
    if (!selectedGuildId || selectedChannelIds.length === 0) return;
    await startExtraction({
      guildId: selectedGuildId,
      channelIds: selectedChannelIds,
      includeThreads,
      mode,
      limitPerChannel: mode === 'limit' ? limitPerChannel : undefined,
      afterDate: mode === 'date_range' && afterDate ? afterDate : undefined,
      beforeDate: mode === 'date_range' && beforeDate ? beforeDate : undefined,
    });
  }

  if (status.state !== 'connected' && !archiveSummary) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-slate-100">Archive Extraction</h2>
        <Card>
          <CardHeader>
            <CardTitle>Bot Not Connected</CardTitle>
            <CardDescription>
              Connect your Discord Bot in Settings before selecting channels to archive.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-100">Archive Extraction</h2>
        <p className="text-sm text-slate-400">
          Extract accessible channel and thread histories into temporary backend memory. Data clears
          when the local server stops.
        </p>
      </div>

      {extractionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <p>{extractionError}</p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Extraction Setup</CardTitle>
            <CardDescription>
              Choose a server, accessible channels, and extraction bounds
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="archive-guild" className="block font-medium text-slate-300">
                Server
              </label>
              <select
                id="archive-guild"
                value={selectedGuildId}
                onChange={(e) => handleGuildChange(e.target.value)}
                disabled={isRunning}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-300">
                  Accessible Channels ({accessibleChannels.length})
                </span>
                {accessibleChannels.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedChannelIds(
                        selectedChannelIds.length === accessibleChannels.length
                          ? []
                          : accessibleChannels.map((c) => c.id)
                      )
                    }
                    className="text-sky-400 hover:underline"
                  >
                    {selectedChannelIds.length === accessibleChannels.length
                      ? 'Clear selection'
                      : 'Select all'}
                  </button>
                )}
              </div>

              {loadingChannelsGuildId === selectedGuildId ? (
                <div className="flex items-center gap-2 text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Loading channels…
                </div>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                  {accessibleChannels.length === 0 ? (
                    <p className="p-2 text-slate-400">No accessible text channels in this server.</p>
                  ) : (
                    accessibleChannels.map((ch) => (
                      <label
                        key={ch.id}
                        className="flex cursor-pointer items-center justify-between rounded px-2 py-1 hover:bg-slate-900"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedChannelIds.includes(ch.id)}
                            onChange={() => toggleChannel(ch.id)}
                            disabled={isRunning}
                          />
                          <span className="text-slate-200">#{ch.name}</span>
                        </span>
                        <Badge variant="neutral">{ch.type}</Badge>
                      </label>
                    ))
                  )}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={includeThreads}
                onChange={(e) => setIncludeThreads(e.target.checked)}
                disabled={isRunning}
              />
              Include accessible child threads (active &amp; public archived)
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="extraction-mode" className="block font-medium text-slate-300">
                  Extraction Mode
                </label>
                <select
                  id="extraction-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ExtractionMode)}
                  disabled={isRunning}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="limit">Message limit per channel</option>
                  <option value="all">All accessible history</option>
                  <option value="date_range">Date range</option>
                </select>
              </div>

              {mode === 'limit' && (
                <div className="space-y-1.5">
                  <label htmlFor="limit-per-channel" className="block font-medium text-slate-300">
                    Max Messages / Channel
                  </label>
                  <input
                    id="limit-per-channel"
                    type="number"
                    min={1}
                    max={50000}
                    value={limitPerChannel}
                    onChange={(e) => setLimitPerChannel(Number(e.target.value) || 100)}
                    disabled={isRunning}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
              )}
            </div>

            {mode === 'date_range' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="after-date" className="block font-medium text-slate-300">
                    After (inclusive, UTC)
                  </label>
                  <input
                    id="after-date"
                    type="date"
                    value={afterDate}
                    onChange={(e) => setAfterDate(e.target.value)}
                    disabled={isRunning}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="before-date" className="block font-medium text-slate-300">
                    Before (inclusive, UTC)
                  </label>
                  <input
                    id="before-date"
                    type="date"
                    value={beforeDate}
                    onChange={(e) => setBeforeDate(e.target.value)}
                    disabled={isRunning}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <Button
                onClick={() => void handleStart()}
                disabled={
                  status.state !== 'connected' ||
                  isStarting ||
                  isRunning ||
                  selectedChannelIds.length === 0
                }
              >
                {isStarting || isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Start Extraction
              </Button>
              {isRunning && (
                <Button
                  variant="outline"
                  onClick={() => void cancelExtraction()}
                  disabled={isCancelling}
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  Cancel
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <CardTitle>Extraction Progress</CardTitle>
            </div>
            <CardDescription>Live job telemetry from local backend</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {!activeJob ? (
              <p className="text-slate-400">No active extraction job yet.</p>
            ) : (
              <dl className="grid grid-cols-2 gap-y-2">
                <dt className="text-slate-400">Status</dt>
                <dd className="text-right">
                  <Badge
                    variant={
                      activeJob.status === 'completed'
                        ? 'success'
                        : activeJob.status === 'failed'
                          ? 'danger'
                          : activeJob.status === 'cancelled'
                            ? 'warning'
                            : 'info'
                    }
                  >
                    {activeJob.status}
                  </Badge>
                </dd>
                <dt className="text-slate-400">Current Channel</dt>
                <dd className="truncate text-right text-slate-200">
                  {activeJob.currentChannelName ?? '—'}
                </dd>
                <dt className="text-slate-400">Fetched Messages</dt>
                <dd className="text-right font-mono text-slate-200">{activeJob.fetchedMessages}</dd>
                <dt className="text-slate-400">Channels Done</dt>
                <dd className="text-right font-mono text-slate-200">
                  {activeJob.completedChannels} / {activeJob.totalChannels}
                </dd>
                <dt className="text-slate-400">Skipped</dt>
                <dd className="text-right font-mono text-slate-200">{activeJob.skippedChannels}</dd>
                <dt className="text-slate-400">Started</dt>
                <dd className="text-right text-slate-400">
                  {format(new Date(activeJob.startedAt), 'HH:mm:ss')}
                </dd>
              </dl>
            )}

            {activeJob && activeJob.errors.length > 0 && (
              <div className="space-y-1 border-t border-slate-800 pt-2">
                <p className="font-medium text-amber-300">Warnings / Errors ({activeJob.errors.length})</p>
                <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-slate-400">
                  {activeJob.errors.map((err, idx) => (
                    <li key={`${err.channelId ?? 'job'}-${idx}`}>
                      [{err.code}] {err.channelName ? `${err.channelName}: ` : ''}
                      {err.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {archiveSummary && archivePage && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>
                Temporary Archive Preview ({archiveSummary.messageCount} messages)
              </CardTitle>
              <CardDescription>
                {archiveSummary.guildName} · {archiveSummary.channelCount} channel(s) · Stored in
                memory only
              </CardDescription>
            </div>
            <Button
              variant="outline"
              onClick={() => void removeArchive(archiveSummary.archiveId)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete Archive
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {isLoadingPage ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Loading messages…
              </div>
            ) : archivePage.messages.length === 0 ? (
              <p className="text-xs text-slate-400">No messages stored in this archive.</p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {archivePage.messages.map((msg) => (
                  <div key={msg.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200">
                        {msg.author.displayName ?? msg.author.username}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {format(new Date(msg.timestamp), 'PPpp')}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-300">
                      {msg.content || <em className="text-slate-500">(empty text content)</em>}
                    </p>
                    {msg.attachments.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {msg.attachments.map((att) => (
                          <Badge key={att.id} variant="neutral">
                            <Paperclip className="h-3 w-3" aria-hidden="true" />
                            {att.filename}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs text-slate-400">
              <span>
                Showing {archivePage.offset + 1}–
                {Math.min(archivePage.offset + archivePage.messages.length, archivePage.totalCount)} of{' '}
                {archivePage.totalCount}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={archivePage.offset === 0 || isLoadingPage}
                  onClick={() =>
                    void loadArchivePage(
                      archivePage.archiveId,
                      Math.max(0, archivePage.offset - archivePage.limit),
                      archivePage.limit
                    )
                  }
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={!archivePage.hasMore || isLoadingPage}
                  onClick={() =>
                    void loadArchivePage(
                      archivePage.archiveId,
                      archivePage.offset + archivePage.limit,
                      archivePage.limit
                    )
                  }
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
