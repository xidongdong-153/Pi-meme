import { BrowserWindow, screen, systemPreferences, type Rectangle } from 'electron'
import type { CursorGlow, CursorRipple, CursorTrailSegment } from '@trycua/cua-driver'
import { loadCuaSdk, type CuaSdk } from './driver'

export type AgentCursorActionKind = 'move' | 'click' | 'drag' | 'scroll' | 'type' | 'action'

export type AgentCursorEvent = {
  x: number
  y: number
  from?: { x: number; y: number }
  targetRect?: { x: number; y: number; width: number; height: number }
  kind: AgentCursorActionKind
  appName?: string
  label?: string
}

export type AgentCursorSampleFrame = {
  tMs: number
  x: number
  y: number
  heading: number
  squish: number
  glow?: CursorGlow
  trail: CursorTrailSegment[]
  ripple?: CursorRipple
}

type OverlayRenderPayload = {
  frames: AgentCursorSampleFrame[]
  badgeText: string
}

const idleHideDelayMs = 15_000
const maxMoveDurationS = 1.5
const maxMoveFrames = 120
const clickEffectDurationS = 0.36
const frameStepS = 1 / 60

const overlayHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    pointer-events: none;
    user-select: none;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  let rafId = 0;
  let runToken = 0;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  function clear() {
    runToken++;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    const { w, h } = resize();
    ctx.clearRect(0, 0, w, h);
  }

  function drawPointer(x, y, squish, badgeText) {
    const scale = Math.max(0.5, 1 - (squish || 0) * 0.25);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(15, 23, 42, 0.36)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 18.5);
    ctx.lineTo(4.6, 14.3);
    ctx.lineTo(8.4, 21.8);
    ctx.lineTo(11.3, 20.4);
    ctx.lineTo(7.4, 12.9);
    ctx.lineTo(13.4, 12.6);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
    ctx.restore();

    if (badgeText) {
      ctx.save();
      ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const padX = 8;
      const height = 20;
      const textWidth = Math.min(220, Math.ceil(ctx.measureText(badgeText).width));
      const boxW = textWidth + padX * 2;
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const bx = Math.min(Math.max(6, x + 14), Math.max(6, vw - boxW - 6));
      const by = Math.min(Math.max(6, y + 22), Math.max(6, vh - height - 6));
      const r = 10;

      ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.moveTo(bx + r, by);
      ctx.arcTo(bx + boxW, by, bx + boxW, by + height, r);
      ctx.arcTo(bx + boxW, by + height, bx, by + height, r);
      ctx.arcTo(bx, by + height, bx, by, r);
      ctx.arcTo(bx, by, bx + boxW, by, r);
      ctx.closePath();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + padX, by + height / 2 + 0.5, 220);
      ctx.restore();
    }
  }

  function drawFrame(frame, badgeText, steady) {
    const { w, h } = resize();
    ctx.clearRect(0, 0, w, h);

    if (!steady && frame.glow && frame.glow.alpha > 0 && frame.glow.r > 0) {
      const g = frame.glow;
      const grad = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.r);
      grad.addColorStop(0, 'rgba(59, 130, 246, ' + Math.min(1, g.alpha) + ')');
      grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!steady && Array.isArray(frame.trail) && frame.trail.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < frame.trail.length; i++) {
        const seg = frame.trail[i];
        if (!seg || seg.alpha <= 0 || seg.width <= 0) continue;
        ctx.beginPath();
        ctx.moveTo(seg.ax, seg.ay);
        ctx.lineTo(seg.bx, seg.by);
        ctx.lineWidth = seg.width;
        ctx.strokeStyle = 'rgba(59, 130, 246, ' + Math.min(1, seg.alpha) + ')';
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!steady && frame.ripple && frame.ripple.alpha > 0 && frame.ripple.r > 0) {
      const rp = frame.ripple;
      ctx.save();
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, rp.width || 2);
      ctx.strokeStyle = 'rgba(59, 130, 246, ' + Math.min(1, rp.alpha) + ')';
      ctx.stroke();
      ctx.restore();
    }

    drawPointer(frame.x, frame.y, steady ? 0 : frame.squish, badgeText);
  }

  window.__piClearCuaCursor = clear;
  window.__piRenderCuaCursor = (payload) => {
    clear();
    const frames = payload && Array.isArray(payload.frames) ? payload.frames : [];
    const badgeText = payload && typeof payload.badgeText === 'string' ? payload.badgeText : '';
    if (frames.length === 0) return;
    const token = runToken;
    const start = performance.now();
    const lastFrame = frames[frames.length - 1];
    const totalMs = lastFrame ? lastFrame.tMs : 0;
    let cursorIdx = 0;

    function tick(now) {
      if (token !== runToken) return;
      const elapsed = now - start;
      while (cursorIdx + 1 < frames.length && frames[cursorIdx + 1].tMs <= elapsed) {
        cursorIdx++;
      }
      if (elapsed >= totalMs) {
        drawFrame(lastFrame, badgeText, true);
        rafId = 0;
        return;
      }
      drawFrame(frames[cursorIdx], badgeText, false);
      rafId = requestAnimationFrame(tick);
    }

    drawFrame(frames[0], badgeText, false);
    if (frames.length > 1 && totalMs > 0) {
      rafId = requestAnimationFrame(tick);
    }
  };
})();
</script>
</body>
</html>`

function clampPointToBounds(point: { x: number; y: number }, bounds: Rectangle): { x: number; y: number } {
  const maxX = bounds.x + Math.max(1, bounds.width) - 1
  const maxY = bounds.y + Math.max(1, bounds.height) - 1
  return {
    x: Math.min(maxX, Math.max(bounds.x, point.x)),
    y: Math.min(maxY, Math.max(bounds.y, point.y)),
  }
}

function formatBadgeText(event: AgentCursorEvent): string {
  const parts = [event.appName?.trim(), event.label?.trim()].filter((item): item is string => Boolean(item))
  const joined = parts.join(' · ')
  if (!joined) return 'Pi'
  return joined.length > 48 ? `${joined.slice(0, 45)}...` : joined
}

export function sampleCuaCursorAnimation(
  sdk: CuaSdk,
  from: { x: number; y: number },
  event: AgentCursorEvent,
  reducedMotion: boolean,
): { frames: AgentCursorSampleFrame[]; finalPoint: { x: number; y: number } } {
  const base = sdk.defaultCursorMotionParams()
  const params = {
    ...base,
    effects: sdk.CursorMotionEffects.new({
      glow: reducedMotion ? sdk.CursorEffectSetting.Off : sdk.CursorEffectSetting.On,
      trail: reducedMotion ? sdk.CursorEffectSetting.Off : sdk.CursorEffectSetting.On,
      ripple: reducedMotion ? sdk.CursorEffectSetting.Off : sdk.CursorEffectSetting.On,
      squish: reducedMotion ? sdk.CursorEffectSetting.Off : sdk.CursorEffectSetting.On,
    }),
  }
  const traj = sdk.planCursorMove(
    params,
    sdk.CursorMoveRequest.new({
      fromPoint: sdk.CursorMotionPoint.new({ x: from.x, y: from.y }),
      toPoint: sdk.CursorMotionPoint.new({ x: event.x, y: event.y }),
      ...(event.targetRect ? { target: sdk.CursorMotionRect.new(event.targetRect) } : {}),
      seed: `pi-meme-${Math.round(event.x)}-${Math.round(event.y)}`,
      reducedMotion,
    }),
  )
  try {
    const frames: AgentCursorSampleFrame[] = []
    const rawLinger = traj.linger()
    const maxMoveT = Number.isFinite(rawLinger) && rawLinger > 0 ? Math.min(rawLinger, maxMoveDurationS) : 0
    for (let i = 0; i < maxMoveFrames; i++) {
      const t = i === maxMoveFrames - 1 ? maxMoveT : Math.min(maxMoveT, i * frameStepS)
      const sample = traj.sampleAt(t)
      const effect = traj.effectFrame(t, true)
      frames.push({
        tMs: Math.round(t * 1000),
        x: sample.x,
        y: sample.y,
        heading: sample.heading,
        squish: effect.squish,
        ...(effect.glow ? { glow: effect.glow } : {}),
        trail: effect.trail ?? [],
        ...(effect.ripple ? { ripple: effect.ripple } : {}),
      })
      if (t >= maxMoveT) break
    }

    if (event.kind === 'click' || event.kind === 'drag') {
      const effects = traj.effects()
      const lastMove = frames[frames.length - 1]
      const baseTMs = lastMove ? lastMove.tMs : 0
      const baseHeading = lastMove ? lastMove.heading : Math.PI / 4
      for (let i = 0; ; i++) {
        const age = Math.min(clickEffectDurationS, i * frameStepS)
        const clickEffect = sdk.cursorClickEffects(effects, age, event.x, event.y)
        frames.push({
          tMs: baseTMs + Math.round(age * 1000),
          x: event.x,
          y: event.y,
          heading: baseHeading,
          squish: clickEffect.squish,
          ...(clickEffect.glow ? { glow: clickEffect.glow } : {}),
          trail: clickEffect.trail ?? [],
          ...(clickEffect.ripple ? { ripple: clickEffect.ripple } : {}),
        })
        if (age >= clickEffectDurationS) break
      }
    }

    return { frames, finalPoint: { x: event.x, y: event.y } }
  } finally {
    if ('uniffiDestroy' in traj && typeof traj.uniffiDestroy === 'function') {
      ;(traj as { uniffiDestroy: () => void }).uniffiDestroy()
    }
  }
}

export class AgentCursorOverlay {
  private win: BrowserWindow | undefined
  private readyPromise: Promise<void> | undefined
  private lastPoint: { x: number; y: number } | undefined
  private idleTimer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  private sequence = 0

  private async ensureWindow(displayBounds: Rectangle): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed()) {
      const current = this.win.getBounds()
      if (
        current.x !== displayBounds.x ||
        current.y !== displayBounds.y ||
        current.width !== displayBounds.width ||
        current.height !== displayBounds.height
      ) {
        this.win.setBounds(displayBounds, false)
      }
      if (this.readyPromise) await this.readyPromise
      return this.win
    }

    const win = new BrowserWindow({
      x: displayBounds.x,
      y: displayBounds.y,
      width: displayBounds.width,
      height: displayBounds.height,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      fullscreenable: false,
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    win.setIgnoreMouseEvents(true, { forward: false })
    win.setFocusable(false)
    win.setAlwaysOnTop(true, 'screen-saver')
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    }
    win.on('closed', () => {
      if (this.win === win) {
        this.win = undefined
        this.readyPromise = undefined
      }
    })
    this.win = win
    this.readyPromise = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(overlayHtml)}`)
    await this.readyPromise
    return win
  }

  animateTo(event: AgentCursorEvent): void {
    void this.runAnimateTo(event).catch(() => {
      /* 浮层绘制失败不干扰主操作链路。 */
    })
  }

  private async runAnimateTo(event: AgentCursorEvent): Promise<void> {
    if (this.disposed || !Number.isFinite(event.x) || !Number.isFinite(event.y)) return
    const seq = ++this.sequence
    const display = screen.getDisplayNearestPoint({ x: Math.round(event.x), y: Math.round(event.y) })
    const bounds = display.bounds
    const from = clampPointToBounds(event.from ?? this.lastPoint ?? { x: event.x - 24, y: event.y - 24 }, bounds)
    this.lastPoint = { x: event.x, y: event.y }

    const reducedMotion = systemPreferences.getAnimationSettings?.()?.prefersReducedMotion ?? false
    const sdk = await loadCuaSdk()
    if (this.disposed || seq !== this.sequence) return

    const sampled = sampleCuaCursorAnimation(sdk, from, event, reducedMotion)
    const localFrames: AgentCursorSampleFrame[] = sampled.frames.map((frame) => ({
      ...frame,
      x: frame.x - bounds.x,
      y: frame.y - bounds.y,
      ...(frame.glow ? { glow: { ...frame.glow, x: frame.glow.x - bounds.x, y: frame.glow.y - bounds.y } } : {}),
      trail: frame.trail.map((seg) => ({
        ...seg,
        ax: seg.ax - bounds.x,
        ay: seg.ay - bounds.y,
        bx: seg.bx - bounds.x,
        by: seg.by - bounds.y,
      })),
      ...(frame.ripple
        ? { ripple: { ...frame.ripple, x: frame.ripple.x - bounds.x, y: frame.ripple.y - bounds.y } }
        : {}),
    }))

    const win = await this.ensureWindow(bounds)
    if (this.disposed || seq !== this.sequence || win.isDestroyed()) return

    const payload: OverlayRenderPayload = {
      frames: localFrames,
      badgeText: formatBadgeText(event),
    }
    win.showInactive()
    await win.webContents.executeJavaScript(`window.__piRenderCuaCursor(${JSON.stringify(payload)})`, true)
    if (this.disposed || seq !== this.sequence) return

    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined
      this.hide()
    }, idleHideDelayMs)
  }

  hide(): void {
    this.sequence++
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = undefined
    }
    if (this.win && !this.win.isDestroyed()) {
      void this.win.webContents.executeJavaScript('window.__piClearCuaCursor?.()', true).catch(() => {})
      this.win.hide()
    }
  }

  dispose(): void {
    this.disposed = true
    this.sequence++
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = undefined
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy()
    }
    this.win = undefined
    this.readyPromise = undefined
    this.lastPoint = undefined
  }
}
