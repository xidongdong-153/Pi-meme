import { AccessSandbox } from '../sdk/access-sandbox'

export function create(context: { registerSandbox: (factory: typeof AccessSandbox.create) => void }) {
  context.registerSandbox(AccessSandbox.create)
  return []
}
