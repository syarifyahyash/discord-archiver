import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Hash,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react';
import { useDiscordStore } from '../stores/discord.store';
import { useArchiveStore } from '../stores/archive.store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';

export function ServersPage() {
  const { status, guilds, isLoadingGuilds, errorMessage, refreshStatus, loadGuilds } =
    useDiscordStore();
  const { channelsByGuild, loadingChannelsGuildId, channelsError, loadGuildChannels } =
    useArchiveStore();
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const isConnected = status.state === 'connected';
  const selectedChannels = selectedGuildId ? channelsByGuild[selectedGuildId] : undefined;

  async function handleInspectChannels(guildId: string) {
    setSelectedGuildId(guildId);
    await loadGuildChannels(guildId);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-100">Servers</h2>
          <p className="text-sm text-slate-400">
            Guilds and per-channel permissions accessible by your connected Discord bot.
          </p>
        </div>
        {isConnected && (
          <Button
            variant="outline"
            onClick={() => void loadGuilds()}
            disabled={isLoadingGuilds}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingGuilds ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh Servers
          </Button>
        )}
      </div>

      {!isConnected ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <CardTitle>No Bot Connected</CardTitle>
            </div>
            <CardDescription>
              Connect your Discord Bot in the Settings page to view accessible servers.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs text-slate-400">
            This application does not assume access to any server or channel until your bot is
            explicitly invited with <code className="text-slate-200">View Channels</code> and{' '}
            <code className="text-slate-200">Read Message History</code> (integer{' '}
            <code className="text-slate-200">66560</code>).
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {(errorMessage || channelsError) && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {errorMessage ?? channelsError}
            </div>
          )}

          {guilds.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-slate-400">
                Your bot is connected, but it is not currently a member of any accessible servers.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {guilds.map((guild) => {
                const isSelected = selectedGuildId === guild.id;
                const isLoadingThis = loadingChannelsGuildId === guild.id;
                return (
                  <Card
                    key={guild.id}
                    className={isSelected ? 'border-sky-500/60' : undefined}
                  >
                    <CardHeader className="flex-row items-center gap-3 space-y-0">
                      {guild.iconUrl ? (
                        <img
                          src={guild.iconUrl}
                          alt={guild.name}
                          className="h-10 w-10 rounded-lg border border-slate-700 object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                          <Server className="h-5 w-5" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <CardTitle className="truncate">{guild.name}</CardTitle>
                        <CardDescription className="truncate font-mono text-[11px]">
                          ID: {guild.id}
                        </CardDescription>
                      </div>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        {guild.memberCount !== null ? `${guild.memberCount} members` : 'Unknown'}
                      </span>
                      <Button
                        variant="outline"
                        onClick={() => void handleInspectChannels(guild.id)}
                        disabled={isLoadingThis}
                      >
                        {isLoadingThis && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        )}
                        View Channels
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {selectedGuildId && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Discovered Channels</CardTitle>
                  <CardDescription>
                    {selectedChannels
                      ? `${selectedChannels.accessibleCount} accessible · ${selectedChannels.inaccessibleCount} inaccessible or non-history`
                      : 'Checking per-channel permissions…'}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {loadingChannelsGuildId === selectedGuildId ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Inspecting channels and thread permissions…
                  </div>
                ) : selectedChannels && selectedChannels.channels.length === 0 ? (
                  <p className="py-4 text-xs text-slate-400">
                    No channels found in this guild.
                  </p>
                ) : (
                  selectedChannels && (
                    <div className="divide-y divide-slate-800/80">
                      {selectedChannels.channels.map((ch) => (
                        <div
                          key={ch.id}
                          className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Hash className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                              <span className="truncate text-xs font-medium text-slate-100">
                                {ch.name}
                              </span>
                              <Badge variant="neutral">{ch.type}</Badge>
                              {ch.parentName && (
                                <span className="truncate text-[11px] text-slate-500">
                                  in {ch.parentName}
                                </span>
                              )}
                            </div>
                            {ch.permissions.reason && (
                              <p className="mt-0.5 pl-5 text-[11px] text-slate-400">
                                {ch.permissions.reason}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 pl-5 sm:pl-0">
                            {ch.permissions.isAccessible && ch.permissions.supportsHistory ? (
                              <Badge variant="success">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Accessible
                              </Badge>
                            ) : (
                              <Badge variant="warning">
                                <Lock className="h-3 w-3" aria-hidden="true" />
                                Inaccessible
                              </Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
