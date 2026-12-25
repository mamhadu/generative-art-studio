/// <reference types="vite/client" />

/**
 * PWA helpers: service-worker registration, display-mode detection and the
 * `beforeinstallprompt` flow. All browser access is guarded so importing this
 * module never throws in SSR or unsupported browsers.
 */

/** Minimal typing for Chromium's non-standard `beforeinstallprompt` event. */
interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
/** Event listeners registered by initInstallPrompt, kept for cleanup. */
let detachInstallListeners: (() => void) | null = null
const availabilityListeners = new Set<(available: boolean) => void>()

function notifyAvailability(): void {
  const available = deferredPrompt !== null
  for (const cb of availabilityListeners) {
    try {
      cb(available)
    } catch (err) {
      console.warn('[pwa] Install availability listener failed:', err)
    }
  }
}

/** Register the production service worker (never runs in dev). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return
    if (!('serviceWorker' in navigator)) return
    const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : window.location.href
    // BASE_URL is './' with the relative Vite config, so resolve against the
    // document (which lives at the deployment root of the GitHub Pages subpath).
    const swUrl = new URL(`${import.meta.env.BASE_URL}sw.js`, base).href
    const scopeUrl = new URL('./', base).href
    const register = () => {
      navigator.serviceWorker.register(swUrl, { scope: scopeUrl }).catch((err) => {
        console.warn('[pwa] Service worker registration failed:', err)
      })
    }
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register, { once: true })
  } catch (err) {
    console.warn('[pwa] Service worker registration failed:', err)
  }
}

/** True when the app is running as an installed / standalone PWA window. */
export function isStandalone(): boolean {
  try {
    if (typeof window === 'undefined') return false
    const displayStandalone =
      typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
    const iosStandalone =
      typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true
    return displayStandalone || iosStandalone
  } catch {
    return false
  }
}

/** True on iOS / iPadOS browsers, where install is done via the Share menu. */
export function isIos(): boolean {
  try {
    if (typeof navigator === 'undefined') return false
    const ua = navigator.userAgent || ''
    const isAppleMobile = /iPad|iPhone|iPod/i.test(ua)
    // iPadOS 13+ reports a desktop Macintosh UA but has touch points.
    const isTouchMac = /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1
    return isAppleMobile || isTouchMac
  } catch {
    return false
  }
}

/**
 * Attach the `beforeinstallprompt` / `appinstalled` listeners. Returns a
 * cleanup function. Safe to call multiple times; cleanup restores listeners.
 */
export function initInstallPrompt(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (detachInstallListeners) return () => {}

  const onBeforeInstallPrompt = (event: Event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    notifyAvailability()
  }
  const onAppInstalled = () => {
    deferredPrompt = null
    notifyAvailability()
  }

  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  window.addEventListener('appinstalled', onAppInstalled)

  const detach = () => {
    window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.removeEventListener('appinstalled', onAppInstalled)
    if (detachInstallListeners === detach) detachInstallListeners = null
  }
  detachInstallListeners = detach
  return detach
}

/**
 * Subscribe to install availability changes. The callback fires immediately
 * with the current state, then whenever the prompt becomes available or the
 * app gets installed / the prompt is consumed.
 */
export function onInstallAvailability(cb: (available: boolean) => void): () => void {
  availabilityListeners.add(cb)
  try {
    cb(deferredPrompt !== null)
  } catch (err) {
    console.warn('[pwa] Install availability listener failed:', err)
  }
  return () => {
    availabilityListeners.delete(cb)
  }
}

/** Show the browser install prompt. Resolves 'unavailable' if none is pending. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt
  if (!event) return 'unavailable'
  // A beforeinstallprompt event can only be used once.
  deferredPrompt = null
  notifyAvailability()
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed'
  } catch (err) {
    console.warn('[pwa] Install prompt failed:', err)
    return 'unavailable'
  }
}
