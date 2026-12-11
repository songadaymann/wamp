import {
  getDevicePerformanceMode,
  subscribeDevicePerformanceMode,
} from '../performance/devicePerformanceMode';
import { getFrameRateMode, subscribeFrameRateMode, type FrameRateMode } from '../performance/frameRateMode';
import { hasBlockingModalOpen, watchModals } from '../ui/modalState';

const SAMPLE_COUNT = 24;
const FRAME_MS = 1000 / 60;
// Two 120Hz or four 240Hz ticks comfortably pass despite rAF timestamp jitter.
const AUTO_MIN_FRAME_MS = 1000 / 70;
const PAUSED_OR_MODAL_MAX_FPS = 10;
const BATTERY_SAVER_MAX_FPS = 30;

export class FrameCadenceGate {
  private mode: FrameRateMode;
  private previousNativeAt: number | null = null;
  private previousRenderAt: number | null = null;
  private nextForcedAt: number | null = null;
  private nextThrottleAt: number | null = null;
  private activeMaxFps: number | null = null;
  private samples: number[] = [];
  private nativeHz: number | null = null;
  private autoCap = false;
  private renderedFrames = 0;
  private nativeFrames = 0;
  constructor(mode: FrameRateMode = 'auto') { this.mode = mode; }

  getMode(): FrameRateMode { return this.mode; }
  setMode(mode: FrameRateMode): void { this.mode = mode; this.reset(); }
  resetPacing(): void {
    this.previousRenderAt = null;
    this.nextForcedAt = null;
    this.nextThrottleAt = null;
  }
  reset(): void {
    this.previousNativeAt = null;
    this.resetPacing();
    this.activeMaxFps = null;
    this.samples = [];
    this.nativeHz = null;
    this.autoCap = false;
  }
  shouldRender(now: number, maxFps: number | null = null): boolean {
    if (!Number.isFinite(now)) return true;
    if (this.previousNativeAt !== null) {
      const delta = now - this.previousNativeAt;
      if (delta <= 0 || delta > 250) this.reset();
      else this.samples.push(delta);
    }
    this.previousNativeAt = now;
    this.nativeFrames += 1;
    if (this.samples.length === SAMPLE_COUNT) {
      const sorted = this.samples.sort((a, b) => a - b);
      const median = (sorted[11] + sorted[12]) / 2;
      const stable = sorted.filter(value => Math.abs(value - median) <= median * 0.12).length >= 20;
      if (stable) {
        this.nativeHz = 1000 / median;
        this.autoCap = [120, 240].some(hz => Math.abs(this.nativeHz! - hz) <= hz * 0.045);
      }
      this.samples = [];
    }

    const targetFps = maxFps !== null && Number.isFinite(maxFps) && maxFps > 0 ? maxFps : null;
    if (targetFps !== this.activeMaxFps) {
      const targetIncreased = this.activeMaxFps !== null
        && (targetFps === null || targetFps > this.activeMaxFps);
      if (targetIncreased) {
        // Never hold a freshly unpaused or unblocked frame behind a prior 10fps/30fps deadline.
        this.resetPacing();
      } else {
        this.nextThrottleAt = null;
      }
      this.activeMaxFps = targetFps;
    }

    const elapsed = this.previousRenderAt === null ? Infinity : now - this.previousRenderAt;
    let render = true;
    if (this.mode === 'auto' && this.autoCap) render = elapsed >= AUTO_MIN_FRAME_MS;
    if (this.mode === '60' && this.nextForcedAt !== null) render = render && now + 0.1 >= this.nextForcedAt;
    if (targetFps !== null && this.nextThrottleAt !== null) render = render && now + 0.1 >= this.nextThrottleAt;
    if (render) {
      this.previousRenderAt = now;
      this.renderedFrames += 1;
      if (this.mode === '60') {
        // Retain the deadline remainder rather than discarding elapsed time.
        const previous = this.nextForcedAt ?? now;
        this.nextForcedAt = previous + Math.max(1, Math.floor((now - previous + 0.1) / FRAME_MS) + 1) * FRAME_MS;
      }
      if (targetFps !== null) {
        const throttleMs = 1000 / targetFps;
        const previous = this.nextThrottleAt ?? now;
        this.nextThrottleAt = previous + Math.max(1, Math.floor((now - previous + 0.1) / throttleMs) + 1) * throttleMs;
      }
    }
    return render;
  }
  describe() {
    return {
      mode: this.mode,
      nativeHz: this.nativeHz,
      autoCap: this.mode === 'auto' && this.autoCap,
      targetFps: this.activeMaxFps,
      renderedFrames: this.renderedFrames,
      nativeFrames: this.nativeFrames,
    };
  }
}

export interface FrameCadenceScheduler {
  isRunning: boolean;
  callback: FrameRequestCallback;
  start(callback: FrameRequestCallback, forceSetTimeOut: boolean, delay: number): void;
}
export interface FrameCadencePacingOptions {
  isPaused?: () => boolean;
}
let activeGate: FrameCadenceGate | null = null;
export function getFrameCadenceDebugState() { return activeGate?.describe() ?? null; }

export function installFrameCadencePacing(
  scheduler: FrameCadenceScheduler,
  doc: Document = document,
  options: FrameCadencePacingOptions = {},
): () => void {
  const gate = new FrameCadenceGate(getFrameRateMode());
  activeGate = gate;
  const originalStart = scheduler.start;
  let currentRawCallback = scheduler.callback;
  let currentWrappedCallback = scheduler.callback;
  const canInspectDom = Boolean(
    doc && typeof (doc as Partial<Document>).querySelectorAll === 'function' && (doc as Partial<Document>).body,
  );
  const canWatchModals = canInspectDom && typeof MutationObserver === 'function';
  let blockingModalOpen = canInspectDom ? hasBlockingModalOpen(doc) : false;
  let batterySaver = getDevicePerformanceMode() === 'battery-saver';
  const resolveMaxFps = (): number | null => {
    if (options.isPaused?.()) return PAUSED_OR_MODAL_MAX_FPS;
    const modalOpen = canWatchModals ? blockingModalOpen : (canInspectDom ? hasBlockingModalOpen(doc) : false);
    if (modalOpen && doc.body?.dataset?.appMode !== 'play-world') {
      return PAUSED_OR_MODAL_MAX_FPS;
    }
    if (batterySaver && gate.getMode() !== 'uncapped') {
      return BATTERY_SAVER_MAX_FPS;
    }
    return null;
  };
  const wrap = (callback: FrameRequestCallback): FrameRequestCallback => time => {
    if (doc.hidden) { gate.reset(); callback(time); return; }
    if (gate.shouldRender(time, resolveMaxFps())) callback(time);
  };
  // All loop starts, including visibility wakes and graphics recovery, retain pacing.
  const start: FrameCadenceScheduler['start'] = function (callback, forceSetTimeOut, delay) {
    if (scheduler.isRunning) return;
    gate.reset();
    currentRawCallback = callback;
    currentWrappedCallback = wrap(callback);
    originalStart.call(scheduler, currentWrappedCallback, forceSetTimeOut, delay);
  };
  scheduler.start = start;
  if (scheduler.isRunning) {
    currentWrappedCallback = wrap(currentRawCallback);
    scheduler.callback = currentWrappedCallback;
  }
  const unsubscribe = subscribeFrameRateMode(mode => gate.setMode(mode));
  const unsubscribePerformance = subscribeDevicePerformanceMode(({ mode }) => {
    const next = mode === 'battery-saver';
    if (batterySaver && !next) gate.resetPacing();
    batterySaver = next;
  });
  const stopWatchingModals = canWatchModals
    ? watchModals(doc, () => {
        const next = hasBlockingModalOpen(doc);
        if (blockingModalOpen && !next) gate.resetPacing();
        blockingModalOpen = next;
      })
    : null;
  const authMenu = canWatchModals && typeof doc.getElementById === 'function'
    ? doc.getElementById('auth-panel')
    : null;
  let authMenuOpen = Boolean(authMenu?.classList.contains('menu-open'));
  let authMenuObserver: MutationObserver | null = null;
  if (authMenu && canWatchModals) {
    authMenuObserver = new MutationObserver(() => {
      const next = authMenu.classList.contains('menu-open');
      if (authMenuOpen && !next) gate.resetPacing();
      authMenuOpen = next;
    });
    authMenuObserver.observe(authMenu, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
  }
  const reset = () => gate.reset();
  doc.addEventListener('visibilitychange', reset);
  return () => {
    unsubscribe();
    unsubscribePerformance();
    stopWatchingModals?.();
    authMenuObserver?.disconnect();
    doc.removeEventListener('visibilitychange', reset);
    if (scheduler.start === start) scheduler.start = originalStart;
    if (scheduler.callback === currentWrappedCallback) scheduler.callback = currentRawCallback;
    if (activeGate === gate) activeGate = null;
  };
}
