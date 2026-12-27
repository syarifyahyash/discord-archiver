import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import { useDiscordStore } from '../stores/discord.store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';

export function SettingsPage() {
  const {
    status,
    guilds,
    isSubmitting,
    errorMessage,
    refreshStatus,
    connect,
    disconnect,
    clearError,
  } = useDiscordStore();

  // Ephemeral local input only — cleared immediately on submit/completion.
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function handleConnect(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;

    const candidate = tokenInput;
    // Clear input immediately so the token is not retained in React state.
    setTokenInput('');
    setShowToken(false);
    await connect(candidate);
  }

  const isConnected = status.state === 'connected' && status.bot !== null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-100">
          Discord Bot Connection
        </h2>
        <p className="text-sm text-slate-400">
          Connect your own Discord Bot (BYOB) through the local backend. Tokens are never saved to
          browser storage or sent back from the server.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <CardTitle>Bot Session</CardTitle>
              </div>
              <CardDescription>
                Requires a local backend session protected by HttpOnly cookie and CSRF token
              </CardDescription>
            </div>
            {isConnected ? (
              <Badge variant="success">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Connected
              </Badge>
            ) : isSubmitting ? (
              <Badge variant="info">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Connecting…
              </Badge>
            ) : (
              <Badge variant="neutral">Disconnected</Badge>
            )}
          </CardHeader>

          <CardContent className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                <p>{errorMessage}</p>
              </div>
            )}

            {!isConnected ? (
              <form onSubmit={(e) => void handleConnect(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="discord-bot-token"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Discord Bot Token
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="discord-bot-token"
                      type={showToken ? 'text' : 'password'}
                      value={tokenInput}
                      onChange={(e) => {
                        setTokenInput(e.target.value);
                        if (errorMessage) clearError();
                      }}
                      placeholder="Paste your bot token from Discord Developer Portal"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={isSubmitting}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((prev) => !prev)}
                      aria-label={showToken ? 'Hide token' : 'Show token'}
                      className="absolute right-2.5 text-slate-400 hover:text-slate-200"
                    >
                      {showToken ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <Button type="submit" disabled={isSubmitting || !tokenInput.trim()}>
                  {isSubmitting && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  {isSubmitting ? 'Connecting…' : 'Connect Bot'}
                </Button>
              </form>
            ) : (
              status.bot && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    {status.bot.avatarUrl ? (
                      <img
                        src={status.bot.avatarUrl}
                        alt={status.bot.username}
                        className="h-10 w-10 rounded-full border border-slate-700 object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500/15 text-sky-400">
                        <Bot className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-100">
                        {status.bot.globalName ?? status.bot.username}
                      </p>
                      <p className="truncate font-mono text-xs text-slate-400">
                        @{status.bot.username} · ID: {status.bot.id}
                      </p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-y-2 text-xs">
                    <dt className="text-slate-400">Accessible Servers</dt>
                    <dd className="text-right font-mono text-slate-200">{guilds.length}</dd>
                    <dt className="text-slate-400">Token Stored in Browser</dt>
                    <dd className="text-right font-mono text-emerald-300">No</dd>
                  </dl>

                  <Button
                    variant="outline"
                    onClick={() => void disconnect()}
                    disabled={isSubmitting}
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Disconnect Bot
                  </Button>
                </div>
              )
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <CardTitle>Minimum Requirements</CardTitle>
            </div>
            <CardDescription>Least-privilege Discord configuration</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-slate-300">
            <div>
              <p className="font-medium text-slate-100">Message Content Intent</p>
              <p className="mt-1 text-slate-400">
                Enable <strong className="text-slate-200">Message Content Intent</strong> in the
                Discord Developer Portal under <em>Bot → Privileged Gateway Intents</em>. It is not
                enabled automatically.
              </p>
            </div>
            <div className="border-t border-slate-800/80 pt-3">
              <p className="font-medium text-slate-100">Minimum Permissions</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-400">
                <li>View Channels</li>
                <li>Read Message History</li>
              </ul>
              <p className="mt-2 font-mono text-[11px] text-sky-300">
                Permission Integer: 66560 (0x10400)
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Do not grant Administrator, Manage Server, Manage Messages, or Send Messages.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
