export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
}

export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ApplicationInfo {
  name: string;
  version: string;
  phase: string;
  mode: 'local-first';
  architecture: 'byob-local-backend';
  environment: string;
}

export interface SessionBootstrap {
  csrfToken: string;
  expiresAt: string;
}

export type DiscordConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface DiscordBotInfo {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
}

export interface DiscordGuildSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number | null;
}

export interface DiscordStatusResponse {
  state: DiscordConnectionState;
  bot: DiscordBotInfo | null;
  connectedAt: string | null;
  guildCount: number;
  lastError: ApiError | null;
}

export interface DiscordGuildsResponse {
  guilds: DiscordGuildSummary[];
  fetchedAt: string;
}

export type DiscordChannelKind =
  | 'text'
  | 'announcement'
  | 'forum'
  | 'public_thread'
  | 'private_thread'
  | 'archived_public_thread'
  | 'archived_private_thread'
  | 'voice'
  | 'category'
  | 'other';

export interface ChannelPermissionStatus {
  canViewChannel: boolean;
  canReadHistory: boolean;
  isAccessible: boolean;
  supportsHistory: boolean;
  reason: string | null;
}

export interface DiscordChannelSummary {
  id: string;
  guildId: string;
  name: string;
  type: DiscordChannelKind;
  rawType: number;
  parentId: string | null;
  parentName: string | null;
  position: number | null;
  isThread: boolean;
  isArchived: boolean;
  permissions: ChannelPermissionStatus;
}

export interface DiscordChannelsResponse {
  guildId: string;
  channels: DiscordChannelSummary[];
  accessibleCount: number;
  inaccessibleCount: number;
  fetchedAt: string;
}

export interface MessageAuthor {
  id: string;
  username: string;
  displayName: string | null;
  isBot: boolean;
}

export interface MessageAttachment {
  id: string;
  filename: string;
  contentType: string | null;
  size: number;
  url: string;
  proxyUrl: string | null;
}

export interface MessageEmbedSummary {
  title: string | null;
  description: string | null;
  url: string | null;
}

export interface MessageReactionSummary {
  emoji: string;
  count: number;
}

export interface MessageReferenceInfo {
  messageId: string | null;
  channelId: string | null;
  guildId: string | null;
}

export interface NormalizedMessage {
  id: string;
  channelId: string;
  guildId: string;
  threadId: string | null;
  parentChannelId: string | null;
  author: MessageAuthor;
  content: string;
  timestamp: string;
  editedTimestamp: string | null;
  type: number;
  reference: MessageReferenceInfo | null;
  attachments: MessageAttachment[];
  embeds: MessageEmbedSummary[];
  reactions: MessageReactionSummary[];
}

export type ExtractionMode = 'all' | 'limit' | 'date_range';

export interface StartExtractionRequest {
  guildId: string;
  channelIds: string[];
  includeThreads?: boolean;
  mode: ExtractionMode;
  limitPerChannel?: number;
  afterDate?: string;
  beforeDate?: string;
}

export type ExtractionJobStatusState =
  | 'queued'
  | 'running'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface ExtractionErrorItem {
  channelId: string | null;
  channelName: string | null;
  code: string;
  message: string;
}

export interface ExtractionJobProgress {
  jobId: string;
  archiveId: string;
  guildId: string;
  status: ExtractionJobStatusState;
  currentChannelId: string | null;
  currentChannelName: string | null;
  fetchedMessages: number;
  completedChannels: number;
  totalChannels: number;
  skippedChannels: number;
  errors: ExtractionErrorItem[];
  startedAt: string;
  finishedAt: string | null;
  rateLimitedUntil: string | null;
}

export interface ArchiveChannelStats {
  channelId: string;
  channelName: string;
  messageCount: number;
  categoryName?: string | null;
}

export interface ArchiveSummary {
  archiveId: string;
  guildId: string;
  guildName: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  channelCount: number;
  channels: ArchiveChannelStats[];
}

export interface ArchiveMessagesPage {
  archiveId: string;
  guildId: string;
  guildName: string;
  totalCount: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  messages: NormalizedMessage[];
}
