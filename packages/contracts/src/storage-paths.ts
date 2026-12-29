export const defaultHomeRelativePath = '.pi/meme'
export const defaultDevHomeRelativePath = '.pi/meme-dev'
export const defaultMcpHomeRelativePath = '.pi/meme-mcp'
export const nativePiAgentHomeRelativePath = '.pi/agent'
export const sshHostRuntimeHomeRelativeDirectory = '.local/state/pi-meme/ssh-host'

export const STORAGE_LAYOUT_FORMAT = 'pi-meme'
export const STORAGE_LAYOUT_VERSION = 3
export type StorageLayoutManifest = {
  format: typeof STORAGE_LAYOUT_FORMAT
  version: typeof STORAGE_LAYOUT_VERSION
}

const runtimeDirectory = 'runtime'
const authDirectory = `${runtimeDirectory}/auth`
const stateDirectory = `${runtimeDirectory}/state`
const controlDirectory = `${stateDirectory}/control`
const collaborationDirectory = `${stateDirectory}/collaboration`
const swarmDirectory = `${stateDirectory}/swarm`
const usageDirectory = `${stateDirectory}/usage`
const dataDirectory = `${runtimeDirectory}/data`
const cacheDirectory = `${runtimeDirectory}/cache`
const logsDirectory = `${runtimeDirectory}/logs`

export const storageLayoutRelativePaths = {
  settingsFile: 'settings.json',
  appConfigFile: 'app.json',
  modelsFile: 'models.json',
  mcpFile: 'mcp.json',
  imageGenerationFile: 'image-generation.json',
  profileConfigFile: 'profile.json',
  sshConnectionsFile: 'ssh-connections.json',
  agentsFile: 'AGENTS.md',
  agentsOverrideFile: 'AGENTS.override.md',
  systemFile: 'SYSTEM.md',
  appendSystemFile: 'APPEND_SYSTEM.md',

  skillsDirectory: 'skills',
  promptsDirectory: 'prompts',
  subagentsDirectory: 'subagents',
  themesDirectory: 'themes',
  sessionsDirectory: 'sessions',
  pluginsDirectory: 'plugins',
  pluginPackagesDirectory: 'plugins/packages',
  pluginDataDirectory: 'plugins/data',
  workspacesDirectory: 'workspaces',
  standaloneWorkspacesDirectory: 'workspaces/standalone',
  worktreesDirectory: 'workspaces/worktrees',

  runtimeDirectory,
  manifestFile: `${runtimeDirectory}/storage.json`,
  hostIdFile: `${runtimeDirectory}/host-id`,
  hostLockFile: `${runtimeDirectory}/host.lock`,
  authDirectory,
  authFile: `${authDirectory}/auth.json`,
  authKeyFile: `${authDirectory}/auth.key`,
  deviceIdFile: `${authDirectory}/device-id`,
  testCredentialsFile: `${authDirectory}/test-credentials.json`,
  tmpDirectory: `${runtimeDirectory}/tmp`,

  stateDirectory,
  uiStateFile: `${stateDirectory}/ui-state.json`,
  projectsFile: `${stateDirectory}/projects.json`,
  goalsFile: `${stateDirectory}/goals.json`,
  sessionAttentionFile: `${stateDirectory}/session-attention.json`,
  sessionPermissionsFile: `${stateDirectory}/session-permissions.json`,
  permissionRulesFile: `${stateDirectory}/permission-rules.json`,
  resourcesFile: `${stateDirectory}/resources.json`,
  mcpAuthorizationsFile: `${stateDirectory}/mcp-authorizations.json`,
  pluginsFile: `${stateDirectory}/plugins.json`,
  requestsFile: `${stateDirectory}/requests.jsonl`,
  relocatedMarkerFile: `${stateDirectory}/relocated.json`,
  storageJobFile: `${stateDirectory}/storage-job.json`,
  controlDirectory,
  controlSnapshotFile: `${controlDirectory}/snapshot.json`,
  controlEventsFile: `${controlDirectory}/events.jsonl`,
  controlOperationsFile: `${controlDirectory}/operations.jsonl`,
  collaborationDirectory,
  collaborationPlansFile: `${collaborationDirectory}/plans.json`,
  collaborationRootsDirectory: `${collaborationDirectory}/roots`,
  swarmDirectory,
  swarmRootsDirectory: `${swarmDirectory}/roots`,
  swarmWorkspacesDirectory: `${swarmDirectory}/workspaces`,
  workspacesConfigDirectory: `${stateDirectory}/workspaces`,
  modulesDirectory: `${stateDirectory}/modules`,
  usageDirectory,
  backgroundUsageFile: `${usageDirectory}/background-usage.jsonl`,
  maintenanceDirectory: `${stateDirectory}/maintenance`,

  dataDirectory,
  attachmentsDirectory: `${dataDirectory}/attachments`,
  plansDataDirectory: `${dataDirectory}/plans`,
  temporarySessionsDirectory: `${dataDirectory}/temporary-sessions`,
  builtinSkillsDirectory: `${runtimeDirectory}/builtin-skills`,
  snapshotsDirectory: `${runtimeDirectory}/snapshots`,
  cacheDirectory,
  sessionsCacheFile: `${cacheDirectory}/sessions.json`,
  sessionHistoryCacheDirectory: `${cacheDirectory}/session-history`,
  remoteServicesCacheFile: `${cacheDirectory}/remote-services.json`,
  sshHostPackagesCacheDirectory: `${cacheDirectory}/ssh-host-packages`,
  logsDirectory,
  mcpLogFile: `${logsDirectory}/mcp.log`,
  permissionAuditLogFile: `${logsDirectory}/permission-audit.jsonl`,
} as const

export type StorageLayoutRelativePaths = typeof storageLayoutRelativePaths
