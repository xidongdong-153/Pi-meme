import { ipcRenderer } from 'electron'
import { browserControlChannel, type BrowserControlAction, type BrowserControlState } from '../shared/browser-control'

// The isolated preload owns the controls. There is no bridge in the main world.
window.addEventListener('DOMContentLoaded', () => {
  const name = document.getElementById('name')!
  const marker = document.getElementById('marker')!
  const label = document.getElementById('label')!
  const bind = (action: BrowserControlAction) => {
    document.getElementById(action)!.addEventListener('click', (event) => {
      if (event.isTrusted) ipcRenderer.send(browserControlChannel, action)
    })
  }
  bind('takeOver')
  bind('stop')
  window.addEventListener('wheel', (event) => event.preventDefault(), { passive: false })
  window.addEventListener('contextmenu', (event) => event.preventDefault())
  window.addEventListener('drop', (event) => event.preventDefault())
  ipcRenderer.on(browserControlChannel, (_event, state: BrowserControlState) => {
    document.body.dataset.theme = state.theme
    if (name.textContent !== state.agentName) name.textContent = name.title = state.agentName
    if (label.textContent !== state.label) label.textContent = label.title = state.label
    const point = state.cursor
    marker.toggleAttribute('data-located', !!point)
    if (point) {
      marker.style.setProperty('--x', `${point.x * 100}vw`)
      marker.style.setProperty('--y', `${point.y * 100}vh`)
      marker.toggleAttribute('data-left', point.x > 0.5)
      marker.toggleAttribute('data-above', point.y > 0.5)
    }
  })
  ipcRenderer.send(browserControlChannel, 'ready')
})
