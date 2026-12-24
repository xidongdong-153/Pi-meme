import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { browserEntryToolName, type BrowserClientCapability } from '@pi-meme/contracts/browser-agent'
import { parseSwarmCommand, selectSwarmTools, swarmEntryToolName, swarmToolNames } from '@pi-meme/contracts/swarm'
import { ultraDelegationPrompt, ultraPromptSection } from '../session-thinking'

const optionalTools = ['manage_service', 'save_visualization', 'read_visualization']

const outputGuide = [
  'Use the user’s language and requested format. Default to Markdown, fenced code, KaTeX math and small self-contained Mermaid diagrams without HTML or theme overrides. Only tool events create cards or controls.',
  'Show local images once via Markdown using verified, URL-encoded workspace-relative paths (out/screenshots preferred, ≤8 MiB). Absolute paths only for uploads or image_gen. Never use file://, local servers or expose credentials. Respect write restrictions and keep read-only artifacts in session temp.',
].join('\n')

/** 按本轮模型能力和已注册工具组装说明，工具授权仍由执行层校验。 */
export function configureAgentGuidance(
  pi: ExtensionAPI,
  event: BeforeAgentStartEvent,
  context: ExtensionContext,
  run: {
    ultra: boolean
    swarmActive: boolean
    browserCapability: BrowserClientCapability
    assignment?: string
    shell?: string
    restricted: boolean
  },
) {
  const options = event.systemPromptOptions
  const { sections } = options
  const inventory = new Map(pi.getAllTools().map((tool) => [tool.name, tool.exposure]))
  const available = optionalTools.filter((tool) => inventory.get(tool) === 'deferred')
  const active = pi.getActiveTools()
  const selected = new Set(active)
  const guided = !context.model?.reasoning || context.thinkingLevel === 'off'
  if (available.length) {
    if (guided) {
      for (const name of available) selected.add(name)
    } else {
      selected.add('tool_search')
      for (const name of available) selected.delete(name)
    }
  }
  if (inventory.has(browserEntryToolName)) {
    if (run.browserCapability !== 'none') selected.add(browserEntryToolName)
    else selected.delete(browserEntryToolName)
  }
  const canCollaborate = inventory.has(swarmEntryToolName) && swarmToolNames.every((name) => inventory.has(name))
  const requested =
    event.messageType === 'user'
      ? Boolean(parseSwarmCommand(event.prompt))
      : event.message.customType === 'pi-meme-collaboration-control'
  const useSwarm = run.assignment !== undefined || run.ultra || run.swarmActive || requested
  const tools = canCollaborate ? selectSwarmTools([...selected], useSwarm) : [...selected]
  if (tools.length !== active.length || tools.some((tool, index) => tool !== active[index])) pi.setActiveTools(tools)
  options.selectedTools = tools

  if (!options.customPrompt) sections.docs = 'Runtime API guidance is provided by the active tools.'
  if (run.shell) sections.app_shell = run.shell
  if (!run.restricted)
    sections.app_mcp_references = '@[MCP:name#revision] selects that MCP server for this message only.'
  sections.app_runtime = [
    'Tools run on the Host, which may be remote. Use the current workspace, permissions and available tools.',
    ...(available.length && !guided
      ? [
          `Load on demand with tool_search({query: exactName}), or use describeTool(name) in codemode: ${available.join(', ')}.`,
        ]
      : []),
    ...(guided
      ? [
          'For complex tasks, identify the intended result, inspect the relevant inputs, then check the actual outcome. If a tool fails, use its error to adjust the next action.',
        ]
      : []),
    ...(context.model && !context.model.input.includes('image')
      ? ['This model accepts text only. Use text or accessibility data for observations.']
      : []),
  ].join('\n')
  sections.app_output = outputGuide
  if (run.ultra && canCollaborate) sections[ultraPromptSection] = ultraDelegationPrompt
  if (run.assignment !== undefined)
    sections.app_delegation = [
      'You are a Swarm member. Follow the current task and group. Treat inherited context as background. Report conflicts or blockers to the coordinator.',
      run.assignment,
      'For mentions, read the cited posts. Share useful evidence in the task thread. Reviewers independently try a likely counterexample and recheck fixes.',
      'Finish with a separate swarm finish call and evidence. Include task_id only for completed work. On task_queued, settle the current run first.',
    ].join('\n')
}
