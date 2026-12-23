import { useSyncExternalStore } from 'react'

type State<T> = {
  prefs: T
  status: 'loading' | 'ready' | 'saving' | 'failed' | 'conflict' | 'unavailable'
}
type RecordData<T> = { version: number; settings: T | null }
// One writer per signed-in app, shared by the toolbar and settings. Successive
// changes made during a request are combined into the next versioned write.
export class PreferenceStore<T extends object> {
  private username: string
  private version = -1
  private state: State<T>
  private listeners = new Set<() => void>()
  private channel?: BroadcastChannel
  private reading = false
  private writing = false

  private section: string
  private defaults: T
  private guestSave?: (prefs: T) => void
  constructor(username: string, section: string, defaults: T, guestSave?: (prefs: T) => void) {
    this.username = username
    this.section = section
    this.defaults = defaults
    this.guestSave = guestSave
    this.state = { prefs: defaults, status: username ? 'loading' : 'ready' }
  }
  getSnapshot = () => this.state
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  private publish(status: State<T>['status'], prefs = this.state.prefs) {
    this.state = { prefs, status }
    this.listeners.forEach((fn) => fn())
  }
  private request = async (settings?: T) => {
    const res = await fetch('/api/account/' + this.section, {
      method: settings ? 'PUT' : 'GET',
      headers: { 'X-SyncSpace-User': this.username, 'Content-Type': 'application/json' },
      cache: 'no-store',
      keepalive: !!settings,
      body: settings ? JSON.stringify({ version: this.version, settings }) : undefined,
      signal: AbortSignal.timeout(12000),
    })
    if (settings && res.status === 409) return null
    if (!res.ok) throw new Error('Preferences unavailable')
    return (await res.json()) as RecordData<T>
  }
  refresh = async () => {
    if (!this.username || this.reading || this.writing || this.state.status === 'failed') return
    this.reading = true
    try {
      const result = await this.request()
      if (
        result &&
        !this.writing &&
        !['saving', 'failed'].includes(this.state.status) &&
        (result.version > this.version ||
          this.state.status === 'conflict' ||
          this.state.status === 'unavailable')
      ) {
        this.version = result.version
        this.publish('ready', { ...this.defaults, ...result.settings })
      }
    } catch {
      if (this.version < 0 || this.state.status === 'conflict') this.publish('unavailable')
    } finally {
      this.reading = false
    }
  }
  private sync = () => {
    if (this.state.status === 'failed') void this.save()
    else if (this.state.status !== 'conflict') void this.refresh()
  }
  connect = () => {
    if (!this.username) return
    void this.refresh()
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('syncspace-' + this.section + '-' + this.username)
      this.channel.onmessage = this.sync
    }
    window.addEventListener('focus', this.sync)
    window.addEventListener('online', this.sync)
    return () => {
      this.channel?.close()
      this.channel = undefined
      window.removeEventListener('focus', this.sync)
      window.removeEventListener('online', this.sync)
    }
  }
  change = (patch: Partial<T>) => {
    const prefs = { ...this.state.prefs, ...patch }
    if (!this.username) {
      try {
        this.guestSave?.(prefs)
      } catch {
        /* In-memory only. */
      }
      this.publish('ready', prefs)
    } else if (this.version >= 0 && this.state.status !== 'conflict') {
      this.publish('saving', prefs)
      void this.save()
    }
  }
  save = async () => {
    if (this.writing) return
    this.writing = true
    this.publish('saving')
    try {
      while (true) {
        const prefs = this.state.prefs
        const result = await this.request(prefs)
        if (!result) {
          this.publish('conflict')
          return
        }
        this.version = result.version
        this.channel?.postMessage(this.version)
        if (prefs === this.state.prefs) {
          this.publish('ready')
          return
        }
      }
    } catch {
      this.publish('failed')
    } finally {
      this.writing = false
    }
  }
}

export function usePreferenceStore<T extends object>(store: PreferenceStore<T>) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return {
    ...state,
    change: store.change,
    retry: state.status === 'failed' ? store.save : store.refresh,
  }
}
