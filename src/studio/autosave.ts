import type { StudioSnapshot } from './types'
import { sanitizeSnapshot } from './defaults'

/** localStorage key for the latest studio autosave. */
export const AUTOSAVE_KEY = 'generative-art-studio:autosave:v1'

export type AutosaveRecord = {
  snapshot: StudioSnapshot
  savedAt: number
}

/** Storage access can throw in private mode / sandboxed frames or be absent during SSR. */
function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}

/**
 * Persist the full studio snapshot. Returns false when storage is unavailable
 * or the write fails (quota exceeded, security error, serialization error).
 */
export function saveAutosave(snapshot: StudioSnapshot): boolean {
  const storage = getStorage()
  if (!storage) return false
  try {
    const record: AutosaveRecord = { savedAt: Date.now(), snapshot }
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

/**
 * Read and sanitize the autosaved snapshot. Returns null when nothing is
 * stored, the payload is malformed, or the storage is unavailable.
 */
export function loadAutosave(): AutosaveRecord | null {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(AUTOSAVE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return null
    const snapshot = sanitizeSnapshot(record.snapshot)
    if (!snapshot) return null
    return { snapshot, savedAt: record.savedAt }
  } catch {
    return null
  }
}

/** Remove the stored autosave (used by "reset / new project"). */
export function clearAutosave(): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(AUTOSAVE_KEY)
  } catch {
    // ignore quota/security errors
  }
}

/** True when a stored autosave entry exists (does not validate its contents). */
export function hasAutosave(): boolean {
  const storage = getStorage()
  if (!storage) return false
  try {
    return storage.getItem(AUTOSAVE_KEY) !== null
  } catch {
    return false
  }
}
