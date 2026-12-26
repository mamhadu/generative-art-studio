import { useCallback, useEffect, useRef, useState } from 'react'
import type { MidiBinding, MidiTarget } from '../studio/types'
import {
  isMidiSupported,
  makeMidiBinding,
  parseMidiMessage,
  upsertMidiBinding,
  type MidiEvent,
  type MidiInputInfo,
} from '../studio/midi'

export type MidiLearnRequest = {
  target: MidiTarget
  autoOverride: boolean
  inputType?: 'cc' | 'note'
}

export type MidiActivity = MidiEvent & { at: number }

export type MidiController = {
  supported: boolean
  connected: boolean
  connecting: boolean
  inputs: MidiInputInfo[]
  error: string
  connect: () => Promise<void>
  disconnect: () => void
  learning: MidiLearnRequest | null
  learn: (request: MidiLearnRequest) => void
  cancelLearn: () => void
  activity: MidiActivity | null
}

export type MidiHookOptions = {
  bindings: MidiBinding[]
  onBindingsChange: (bindings: MidiBinding[]) => void
  onControl: (binding: MidiBinding, value: number) => void
  onTrigger: (binding: MidiBinding) => void
}

const UNSUPPORTED_MESSAGE =
  'Web MIDI is not supported in this browser. Try Chrome, Edge or Opera over HTTPS or localhost.'

export function useMidiController(options: MidiHookOptions): MidiController {
  const [supported] = useState<boolean>(() => isMidiSupported())
  const [connected, setConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [inputs, setInputs] = useState<MidiInputInfo[]>([])
  const [error, setError] = useState<string>(() => (isMidiSupported() ? '' : UNSUPPORTED_MESSAGE))
  const [learning, setLearning] = useState<MidiLearnRequest | null>(null)
  const [activity, setActivity] = useState<MidiActivity | null>(null)

  // Latest props in refs so the long-lived Web MIDI listeners never read stale state.
  // Refs are written in an effect (not during render) per React best practice.
  const bindingsRef = useRef(options.bindings)
  const callbacksRef = useRef({
    onBindingsChange: options.onBindingsChange,
    onControl: options.onControl,
    onTrigger: options.onTrigger,
  })

  const accessRef = useRef<MIDIAccess | null>(null)
  const attachedRef = useRef<Set<MIDIInput>>(new Set())
  const learningRef = useRef<MidiLearnRequest | null>(null)
  const mountedRef = useRef(true)
  const connectingRef = useRef(false)
  const attemptRef = useRef(0)
  const supportedRef = useRef(supported)

  useEffect(() => {
    bindingsRef.current = options.bindings
    callbacksRef.current = {
      onBindingsChange: options.onBindingsChange,
      onControl: options.onControl,
      onTrigger: options.onTrigger,
    }
  })

  useEffect(() => {
    supportedRef.current = supported
  }, [supported])

  const detachAll = useCallback(() => {
    attachedRef.current.forEach((input) => {
      input.onmidimessage = null
    })
    attachedRef.current.clear()
  }, [])

  const handleMessage = useCallback((message: MIDIMessageEvent) => {
    const event = parseMidiMessage(message.data)
    if (!event) return
    if (mountedRef.current) {
      setActivity({ ...event, at: Date.now() })
    }

    const request = learningRef.current
    if (request) {
      if (request.inputType && request.inputType !== event.type) return
      const binding = makeMidiBinding(event, request.target, request.autoOverride, bindingsRef.current)
      const next = upsertMidiBinding(bindingsRef.current, binding)
      // Update the ref immediately so follow-up messages (and rapid re-learns)
      // see the new mapping before React re-renders the parent.
      bindingsRef.current = next
      learningRef.current = null
      if (mountedRef.current) setLearning(null)
      callbacksRef.current.onBindingsChange(next)
      return
    }

    const matches = bindingsRef.current.filter(
      (b) => b.type === event.type && (b.channel === -1 || b.channel === event.channel) && b.number === event.number,
    )
    for (const binding of matches) {
      if (binding.type === 'cc') {
        callbacksRef.current.onControl(binding, event.value / 127)
      } else {
        callbacksRef.current.onTrigger(binding)
      }
    }
  }, [])

  const syncAccess = useCallback(() => {
    const access = accessRef.current
    if (!access) return
    detachAll()
    const nextInputs: MidiInputInfo[] = []
    access.inputs.forEach((input) => {
      input.onmidimessage = handleMessage
      attachedRef.current.add(input)
      if (input.state === 'connected') {
        nextInputs.push({
          id: input.id,
          name: input.name || 'MIDI input',
          manufacturer: input.manufacturer || '',
        })
      }
    })
    if (mountedRef.current) setInputs(nextInputs)
  }, [detachAll, handleMessage])

  const handleStateChange = useCallback(() => {
    syncAccess()
  }, [syncAccess])

  const connect = useCallback(async () => {
    if (!isMidiSupported()) {
      setError(UNSUPPORTED_MESSAGE)
      return
    }
    if (connectingRef.current || accessRef.current) return
    const attempt = attemptRef.current + 1
    attemptRef.current = attempt
    connectingRef.current = true
    setConnecting(true)
    setError('')
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false })
      if (!mountedRef.current || attempt !== attemptRef.current) {
        return
      }
      accessRef.current = access
      access.onstatechange = handleStateChange
      syncAccess()
      setConnected(true)
    } catch (err) {
      if (!mountedRef.current || attempt !== attemptRef.current) return
      const name = err instanceof Error ? err.name : ''
      const detail = err instanceof Error ? err.message : ''
      if (name === 'SecurityError') {
        setError('MIDI permission was blocked. Allow MIDI access and use HTTPS or localhost.')
      } else if (name === 'NotSupportedError') {
        setError(UNSUPPORTED_MESSAGE)
      } else {
        setError(detail || 'Could not connect to MIDI. Check browser permissions and your controller.')
      }
      setConnected(false)
    } finally {
      connectingRef.current = false
      if (mountedRef.current) setConnecting(false)
    }
  }, [handleStateChange, syncAccess])

  const disconnect = useCallback(() => {
    attemptRef.current += 1
    connectingRef.current = false
    const access = accessRef.current
    if (access) access.onstatechange = null
    accessRef.current = null
    detachAll()
    learningRef.current = null
    setConnected(false)
    setConnecting(false)
    setInputs([])
    setActivity(null)
    setLearning(null)
    setError(supportedRef.current ? '' : UNSUPPORTED_MESSAGE)
  }, [detachAll])

  const learn = useCallback((request: MidiLearnRequest) => {
    if (!isMidiSupported()) {
      setError(UNSUPPORTED_MESSAGE)
      return
    }
    const normalized: MidiLearnRequest = {
      target: request.target,
      autoOverride: request.target.kind === 'param' ? request.autoOverride : false,
      inputType: request.inputType,
    }
    learningRef.current = normalized
    setLearning(normalized)
  }, [])

  const cancelLearn = useCallback(() => {
    learningRef.current = null
    setLearning(null)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      attemptRef.current += 1
      const access = accessRef.current
      if (access) access.onstatechange = null
      accessRef.current = null
      detachAll()
      learningRef.current = null
    }
  }, [detachAll])

  return {
    supported,
    connected,
    connecting,
    inputs,
    error,
    connect,
    disconnect,
    learning,
    learn,
    cancelLearn,
    activity,
  }
}
