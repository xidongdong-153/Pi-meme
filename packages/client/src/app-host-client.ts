import type {
  HostApi,
  EventSubscription,
  HostControlEvent,
  HostControlMethodWithoutKey,
  HostControlMutationMethod,
} from '@pi-meme/contracts/app-host'

type HostControlCall =
  | [method: HostControlMethodWithoutKey, args: unknown[]]
  | [method: HostControlMutationMethod, args: unknown[], idempotencyKey: string]

export type AppHostTransport = {
  call: {
    <T>(method: HostControlMethodWithoutKey, args: unknown[]): Promise<T>
    <T>(method: HostControlMutationMethod, args: unknown[], idempotencyKey: string): Promise<T>
  }
  subscribe: (input: EventSubscription, listener: (event: HostControlEvent) => void) => Promise<() => void>
}
export function createAppHostClient(transport: AppHostTransport): HostApi {
  function call<T>(...request: HostControlCall): Promise<T> {
    // JSON 数组中的 undefined 会变成 null；省略末尾可选参数以保留服务端默认值。
    const args = request[1]
    let length = args.length
    while (length && args[length - 1] === undefined) length--
    const params = args.slice(0, length)
    return request.length === 2
      ? transport.call<T>(request[0], params)
      : transport.call<T>(request[0], params, request[2])
  }
  return {
    models: { list: () => call('models.list', []) },
    memory: {
      status: () => call('memory.status', []),
      configure: (patch, revision, options) => call('memory.configure', [patch, revision], options.idempotencyKey),
      list: (query) => call('memory.list', [query]),
      get: (id) => call('memory.get', [id]),
      create: (input, epoch, options) => call('memory.create', [input, epoch], options.idempotencyKey),
      update: (id, input, revision, options) => call('memory.update', [id, input, revision], options.idempotencyKey),
      remove: (id, revision, options) => call('memory.remove', [id, revision], options.idempotencyKey),
      clear: (revision, options) => call('memory.clear', [revision], options.idempotencyKey),
      stop: (id, options) => call('memory.stop', [id], options.idempotencyKey),
      retry: (id, options) => call('memory.retry', [id], options.idempotencyKey),
    },
    contextWindow: {
      list: (ref, query) => call('contextWindow.list', [ref, query]),
      get: (ref, id) => call('contextWindow.get', [ref, id]),
      item: (ref, query) => call('contextWindow.item', [ref, query]),
      reply: (ref, id) => call('contextWindow.reply', [ref, id]),
      piece: (ref, query) => call('contextWindow.piece', [ref, query]),
      image: (ref, query) => call('contextWindow.image', [ref, query]),
    },
    visualizations: {
      list: (ref) => call('visualizations.list', [ref]),
      get: (ref, reference) => call('visualizations.get', [ref, reference]),
    },
    imageGeneration: {
      getConfig: () => call('imageGeneration.getConfig', []),
      saveModel: (input) => call('imageGeneration.saveModel', [input]),
      deleteModel: (id, revision) => call('imageGeneration.deleteModel', [id, revision]),
      setDefault: (id, revision) => call('imageGeneration.setDefault', [id, revision]),
      test: (id) => call('imageGeneration.test', [id]),
    },
    schedules: {
      list: () => call('schedules.list', []),
      get: (ref) => call('schedules.get', [ref]),
      create: (input, options) => call('schedules.create', [input], options.idempotencyKey),
      update: (ref, input, options) => call('schedules.update', [ref, input], options.idempotencyKey),
      pause: (ref, options) => call('schedules.pause', [ref], options.idempotencyKey),
      resume: (ref, options) => call('schedules.resume', [ref], options.idempotencyKey),
      delete: (ref, options) => call('schedules.delete', [ref], options.idempotencyKey),
      runNow: (ref, options) => call('schedules.runNow', [ref], options.idempotencyKey),
      stopRun: (ref, options) => call('schedules.stopRun', [ref], options.idempotencyKey),
      runs: (ref, input) => call('schedules.runs', [ref, input]),
      markRead: (ref, runId, options) => call('schedules.markRead', [ref, runId], options.idempotencyKey),
      resetSession: (ref, options) => call('schedules.resetSession', [ref], options.idempotencyKey),
      draftFromPrompt: (input) => call('schedules.draftFromPrompt', [input]),
    },
    permissions: {
      rules: () => call('permissions.rules', []),
      addRule: (rule, expectedRevision, options) =>
        transport.call('permissions.addRule', [rule, expectedRevision ?? null], options.idempotencyKey),
      removeRule: (id, expectedRevision, options) =>
        transport.call('permissions.removeRule', [id, expectedRevision ?? null], options.idempotencyKey),
      addNetworkRule: (rule, expectedRevision, options) =>
        transport.call('permissions.addNetworkRule', [rule, expectedRevision ?? null], options.idempotencyKey),
      removeNetworkRule: (id, expectedRevision, options) =>
        transport.call('permissions.removeNetworkRule', [id, expectedRevision ?? null], options.idempotencyKey),
      projectOverrides: () => call('permissions.projectOverrides', []),
      setProjectOverride: (cwd, preset, expectedRevision, options) =>
        transport.call(
          'permissions.setProjectOverride',
          [cwd, preset, expectedRevision ?? null],
          options.idempotencyKey,
        ),
      sandboxCapability: () => call('permissions.sandboxCapability', []),
    },
    capabilities: () => call('capabilities', []),
    swarm: {
      get: (ref, teamId) => call('swarm.get', [ref, teamId]),
      read: (ref, input) => call('swarm.read', [ref, input]),
      create: (ref, input, options) => call('swarm.create', [ref, input], options.idempotencyKey),
      post: (ref, teamId, input, options) => call('swarm.post', [ref, teamId, input], options.idempotencyKey),
      manage: (ref, teamId, input, options) => call('swarm.manage', [ref, teamId, input], options.idempotencyKey),
      memberHistory: (ref, teamId, memberId) => call('swarm.memberHistory', [ref, teamId, memberId]),
    },
    plugins: {
      getDefaultAgentPlugins: () => call('plugins.getDefaultAgentPlugins', []),
      setDefaultAgentPlugins: (ids, options) => call('plugins.setDefaultAgentPlugins', [ids], options.idempotencyKey),
    },
    projects: {
      list: () => call('projects.list', []),
      get: (ref) => call('projects.get', [ref]),
      register: (input, options) => call('projects.register', [input], options.idempotencyKey),
      create: (input, options) => call('projects.create', [input], options.idempotencyKey),
      rename: (ref, name, options) => call('projects.rename', [ref, name], options.idempotencyKey),
      setPinned: (ref, pinned, options) => call('projects.setPinned', [ref, pinned], options.idempotencyKey),
      deletePreview: (ref) => call('projects.deletePreview', [ref]),
      delete: (ref, input, options) => call('projects.delete', [ref, input], options.idempotencyKey),
    },
    sessions: {
      create: (input, options) => call('sessions.create', [input], options.idempotencyKey),
      list: (input) => call('sessions.list', [input]),
      get: (ref) => call('sessions.get', [ref]),
      attention: (ref) => call('sessions.attention', [ref]),
      markRead: (ref, observed, options) => call('sessions.markRead', [ref, observed], options.idempotencyKey),
      markUnread: (ref, options) => call('sessions.markUnread', [ref], options.idempotencyKey),
      snapshot: (ref) => call('sessions.snapshot', [ref]),
      history: (ref, input) => call('sessions.history', [ref, input]),
      messages: (ref, input) => call('sessions.messages', [ref, input]),
      message: (ref, input) => call('sessions.message', [ref, input]),
      image: (ref, image, size) => call('sessions.image', size ? [ref, image, size] : [ref, image]),
      rename: (ref, name, options) => call('sessions.rename', [ref, name], options.idempotencyKey),
      setPinned: (ref, pinned, options) => call('sessions.setPinned', [ref, pinned], options.idempotencyKey),
      delete: (ref, options) => call('sessions.delete', [ref], options.idempotencyKey),
      configure: (ref, config, options) => call('sessions.configure', [ref, config], options.idempotencyKey),
      resetPermissionPreset: (ref, options) => call('sessions.resetPermissionPreset', [ref], options.idempotencyKey),
      clearSessionPermissionRules: (ref, options) =>
        call('sessions.clearSessionPermissionRules', [ref], options.idempotencyKey),
      submit: (ref, input, options) => call('sessions.submit', [ref, input], options.idempotencyKey),
      stop: (ref, options) => call('sessions.stop', [ref], options.idempotencyKey),
      stopTask: (ref, options) => call('sessions.stopTask', [ref], options.idempotencyKey),
      continueTask: (ref, configuration, options) =>
        call('sessions.continueTask', [ref, configuration ?? null], options.idempotencyKey),
      pause: (ref, options) => call('sessions.pause', [ref], options.idempotencyKey),
      resume: (ref, options) => call('sessions.resume', [ref], options.idempotencyKey),
      receipt: (id) => call('sessions.receipt', [id]),
      submissions: (ref) => call('sessions.submissions', [ref]),
      cancelSubmission: (id, options) => call('sessions.cancelSubmission', [id], options.idempotencyKey),
    },
    events: {
      read: (input) => call('events.read', [input]),
      subscribe: transport.subscribe.bind(transport),
    },
    files: {
      list: (ref, relativePath) => call('files.list', [ref, relativePath]),
      read: (ref, relativePath) => call('files.read', [ref, relativePath]),
      preview: (ref, relativePath, size) =>
        call('files.preview', size ? [ref, relativePath, size] : [ref, relativePath]),
      search: (ref, input) => call('files.search', [ref, input]),
      write: (ref, input, options) => call('files.write', [ref, input], options.idempotencyKey),
      create: (ref, input, options) => call('files.create', [ref, input], options.idempotencyKey),
      rename: (ref, input, options) => call('files.rename', [ref, input], options.idempotencyKey),
      delete: (ref, input, options) => call('files.delete', [ref, input], options.idempotencyKey),
      watch: (ref) => call('files.watch', [ref]),
      unwatch: (watchId) => call('files.unwatch', [watchId]),
    },
    terminal: {
      list: (root) => call('terminal.list', [root]),
      open: (ref, input, options) => call('terminal.open', [ref, input], options.idempotencyKey),
      attach: (ref) => call('terminal.attach', [ref]),
      input: (ref, data, options) => call('terminal.input', [ref, data], options.idempotencyKey),
      resize: (ref, size, options) => call('terminal.resize', [ref, size], options.idempotencyKey),
      close: (ref, options) => call('terminal.close', [ref], options.idempotencyKey),
    },
    git: {
      availability: (ref) => call('git.availability', [ref]),
      turnChangeSummaries: (ref, entryIds) => call('git.turnChangeSummaries', [ref, entryIds]),
      turnFile: (ref, entryId, path) => call('git.turnFile', [ref, entryId, path]),
      undoTurn: (ref, entryId, options) => call('git.undoTurn', [ref, entryId], options.idempotencyKey),
      environment: (ref) => call('git.environment', [ref]),
      review: (ref, query) => call('git.review', [ref, query]),
      reviewFile: (ref, input) => call('git.reviewFile', [ref, input]),
      reviewOptions: (ref, input) => call('git.reviewOptions', [ref, input]),
      snapshot: (ref) => call('git.snapshot', [ref]),
      diff: (ref, input) => call('git.diff', [ref, input]),
    },
    interaction: {
      respond: (ref, input, options) => call('interaction.respond', [ref, input], options.idempotencyKey),
    },
    agents: {
      list: (ref) => call('agents.list', [ref]),
      get: (id) => call('agents.get', [id]),
      stop: (id, options) => call('agents.stop', [id], options.idempotencyKey),
    },
    activities: {
      list: (ref) => call('activities.list', [ref]),
      logs: (ref, id) => call('activities.logs', [ref, id]),
      stop: (ref, id, options) => call('activities.stop', [ref, id], options.idempotencyKey),
    },
    goals: {
      get: (ref) => call('goals.get', [ref]),
      start: (ref, input, options) => call('goals.start', [ref, input], options.idempotencyKey),
      edit: (ref, input, options) => call('goals.edit', [ref, input], options.idempotencyKey),
      pause: (ref, input, options) => call('goals.pause', [ref, input], options.idempotencyKey),
      resume: (ref, input, options) => call('goals.resume', [ref, input], options.idempotencyKey),
      clear: (ref, input, options) => call('goals.clear', [ref, input], options.idempotencyKey),
    },
    plans: { list: (ref) => call('plans.list', [ref]) },
  }
}
