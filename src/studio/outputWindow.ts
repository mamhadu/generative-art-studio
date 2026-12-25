/**
 * Second-monitor / separate-window clean show output.
 *
 * `open()` must be called synchronously from a user gesture (click handler) so
 * browsers allow `window.open`. The popup mirrors the studio's stage canvas,
 * either through `canvas.captureStream()` -> <video> (low overhead) or, when
 * captureStream is unavailable, a requestAnimationFrame canvas mirror that
 * reads the source through a same-origin opener callback.
 */

const POPUP_NAME = 'gas-show-output'
const POLL_MS = 500

type CaptureStreamCanvas = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream
}

type OpenerWithOutputSource = Window & {
  __gasOutputSource?: () => HTMLCanvasElement | null
}

type PopupWithFallback = Window & {
  __gasOutputFallback?: () => void
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Complete standalone document written into the popup. No app imports needed. */
function buildOutputDocument(label: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(label)} — Output</title>
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
  body { cursor: none; }
  body.show-cursor { cursor: default; }
  #v, #mirror { position: fixed; inset: 0; width: 100vw; height: 100vh; object-fit: contain; background: #000; display: block; }
  #mirror { display: none; }
  #hint { position: fixed; left: 14px; bottom: 12px; z-index: 4; padding: 6px 10px; border-radius: 8px; background: rgba(8, 9, 12, 0.72); color: #cfd6e6; font: 12px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.02em; pointer-events: none; opacity: 1; transition: opacity 0.8s ease; }
  #hint.hidden { opacity: 0; }
  #fs { position: fixed; right: 12px; bottom: 12px; z-index: 5; padding: 7px 12px; border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 8px; background: rgba(8, 9, 12, 0.7); color: #e8ecf5; font: 12px/1 ui-monospace, monospace; cursor: pointer; opacity: 1; transition: opacity 0.5s ease; }
  #fs.hidden { opacity: 0; }
  #fs:hover { background: rgba(20, 24, 32, 0.9); }
  #err { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; padding: 24px; color: #9aa4b8; font: 14px/1.5 system-ui, sans-serif; text-align: center; }
</style>
</head>
<body>
<video id="v" autoplay muted playsinline></video>
<canvas id="mirror"></canvas>
<div id="err">Waiting for studio output…</div>
<div id="hint">Output · F fullscreen · Esc close</div>
<button id="fs" type="button" title="Toggle fullscreen (F)" aria-label="Toggle fullscreen">Fullscreen</button>
<script>
(function () {
  var idleTimer = 0;
  var hintTimer = 0;
  var fs = document.getElementById('fs');
  var hint = document.getElementById('hint');
  var v = document.getElementById('v');
  function wake() {
    document.body.classList.add('show-cursor');
    if (hint) hint.classList.remove('hidden');
    if (fs) fs.classList.remove('hidden');
    clearTimeout(idleTimer);
    clearTimeout(hintTimer);
    idleTimer = setTimeout(function () { document.body.classList.remove('show-cursor'); }, 2000);
    hintTimer = setTimeout(function () {
      if (hint) hint.classList.add('hidden');
      if (fs) fs.classList.add('hidden');
    }, 3000);
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    } else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {});
    }
  }
  window.addEventListener('mousemove', wake, { passive: true });
  window.addEventListener('mousedown', wake, { passive: true });
  window.addEventListener('dblclick', toggleFullscreen);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFullscreen(); }
    else if (e.key === 'Escape') { window.close(); }
  });
  if (fs) fs.addEventListener('click', function (e) { e.stopPropagation(); toggleFullscreen(); });
  wake();
  // Manual mirror fallback when canvas.captureStream() is unavailable.
  window.__gasOutputFallback = function () {
    if (v) { v.srcObject = null; v.style.display = 'none'; }
    var c = document.getElementById('mirror');
    var err = document.getElementById('err');
    if (!c) return;
    c.style.display = 'block';
    var ctx = c.getContext('2d');
    function tick() {
      try {
        var opener = window.opener;
        var src = opener && opener.__gasOutputSource ? opener.__gasOutputSource() : null;
        if (src && src.width && src.height && ctx) {
          if (err) err.style.display = 'none';
          if (c.width !== src.width) c.width = src.width;
          if (c.height !== src.height) c.height = src.height;
          ctx.drawImage(src, 0, 0, c.width, c.height);
        } else if (err && err.style.display !== 'flex') {
          err.style.display = 'flex';
        }
      } catch (e) {
        if (err && err.style.display !== 'flex') err.style.display = 'flex';
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };
})();
</script>
</body>
</html>`
}

export class OutputWindow {
  private popup: Window | null = null
  private stream: MediaStream | null = null
  private pollId: number | null = null
  private source: HTMLCanvasElement | null = null
  private disposed = false

  /** True while the popup is open (cleans up automatically if it was closed). */
  get isOpen(): boolean {
    if (this.popup && this.popup.closed) this.cleanup(false)
    return this.popup !== null && !this.popup.closed
  }

  /**
   * Open (or refresh) the clean output popup. Call synchronously from a click
   * handler. Returns false when the popup is blocked or could not be prepared.
   */
  open(source: HTMLCanvasElement, label = 'Generative Art Studio'): boolean {
    if (this.disposed) return false
    if (typeof window === 'undefined' || typeof document === 'undefined') return false

    // Close any existing popup before opening a fresh one for the new source.
    if (this.popup) this.cleanup(true)

    const screenW = window.screen?.availWidth || 1280
    const screenH = window.screen?.availHeight || 720
    let width = Math.min(1280, screenW)
    let height = Math.round((width * 9) / 16)
    if (height > screenH) {
      height = screenH
      width = Math.round((height * 16) / 9)
    }
    width = Math.max(320, width)
    height = Math.max(180, height)
    const originX = typeof window.screenX === 'number' ? window.screenX : 0
    const originY = typeof window.screenY === 'number' ? window.screenY : 0
    const outerW = window.outerWidth || screenW
    const outerH = window.outerHeight || screenH
    const left = Math.round(originX + Math.max(0, (outerW - width) / 2))
    const top = Math.round(originY + Math.max(0, (outerH - height) / 2))
    const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,menubar=no,toolbar=no,location=no,status=no`

    const popup = window.open('', POPUP_NAME, features)
    if (!popup || popup.closed) return false

    this.source = source
    const capture = (source as CaptureStreamCanvas).captureStream
    let stream: MediaStream | null = null
    if (typeof capture === 'function') {
      try {
        stream = capture.call(source, 60)
      } catch {
        stream = null
      }
    }
    const useMirror = !stream
    const opener = window as unknown as OpenerWithOutputSource
    if (useMirror) {
      opener.__gasOutputSource = () => this.source
    }

    try {
      popup.document.open()
      popup.document.write(buildOutputDocument(label))
      popup.document.close()
    } catch {
      try {
        popup.close()
      } catch {
        // ignore
      }
      if (useMirror) {
        try {
          delete opener.__gasOutputSource
        } catch {
          // ignore
        }
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          try {
            track.stop()
          } catch {
            // ignore
          }
        }
      }
      this.source = null
      return false
    }

    this.popup = popup
    if (stream) {
      this.stream = stream
      const video = popup.document.getElementById('v') as HTMLVideoElement | null
      if (video) {
        video.srcObject = stream
        try {
          const playResult = video.play()
          if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {})
        } catch {
          // autoplay policies normally allow muted autoplay; ignore failures
        }
      } else {
        // Unexpected DOM: fall back to the manual mirror.
        for (const track of stream.getTracks()) {
          try {
            track.stop()
          } catch {
            // ignore
          }
        }
        this.stream = null
        opener.__gasOutputSource = () => this.source
        ;(popup as PopupWithFallback).__gasOutputFallback?.()
      }
    } else {
      ;(popup as PopupWithFallback).__gasOutputFallback?.()
    }

    try {
      popup.focus()
    } catch {
      // focus may be disallowed; the popup is still open
    }

    this.pollId = window.setInterval(() => {
      if (!this.popup || this.popup.closed) this.cleanup(false)
    }, POLL_MS)

    return true
  }

  /** Close the popup (if open) and release the capture stream. */
  close(): void {
    this.cleanup(true)
  }

  /** Toggle the popup; returns the resulting open state. */
  toggle(source: HTMLCanvasElement): boolean {
    if (this.isOpen) {
      this.close()
      return false
    }
    return this.open(source)
  }

  /** Close the popup and mark this instance unusable. */
  dispose(): void {
    this.disposed = true
    this.cleanup(true)
  }

  private cleanup(closePopup: boolean): void {
    if (typeof window !== 'undefined' && this.pollId !== null) {
      window.clearInterval(this.pollId)
    }
    this.pollId = null

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop()
        } catch {
          // ignore
        }
      }
      this.stream = null
    }

    try {
      if (typeof window !== 'undefined') {
        delete (window as unknown as OpenerWithOutputSource).__gasOutputSource
      }
    } catch {
      // ignore
    }

    if (closePopup && this.popup && !this.popup.closed) {
      try {
        this.popup.close()
      } catch {
        // ignore
      }
    }
    this.popup = null
    this.source = null
  }
}
