export const browserControlChannel = 'browser:control-overlay'

export type BrowserControlAction = 'takeOver' | 'stop'

export type BrowserControlState = {
  agentName: string
  label: string
  theme: 'dark' | 'light'
  /** Fraction of the visible view, independent of the chrome's own zoom. */
  cursor?: { x: number; y: number }
}
