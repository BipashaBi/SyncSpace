import { openDB, type DBSchema } from 'idb'
import { ObservableV2 } from 'lib0/observable'
import * as Y from 'yjs'
import type { Provider, UserState } from '@lexical/yjs'
import { api, socketURL, request, previewToken, type Kind } from '../documents'

export type Cursor = { id: string; name: string; color: string; offset: number; time: number }
export type Role = 'owner' | 'editor' | 'viewer'
export type Attachment = { id: string; name: string; bytes: number; imageType?: string }
type View = {
  attachments: Attachment[]
  status: 'loading' | 'unavailable' | 'saving' | 'saved' | 'offline' | 'failed'
  role: Role
  online: number
  title: string
  heading: string
  reason: string
  typing: string
  cursors: Cursor[]
}
type Entry = { key?: number; room: string; data: Uint8Array }
interface Queue extends DBSchema {
  updates: { value: Entry; key: number; indexes: { room: string } }
}
const outbox = () =>
  openDB<Queue>('syncspace-outbox', 1, {
    upgrade(db) {
      db.createObjectStore('updates', { keyPath: 'key', autoIncrement: true }).createIndex(
        'room',
        'room',
      )
    },
  })

function bytes(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
function base64(data: Uint8Array) {
  let s = ''
  for (let i = 0; i < data.length; i += 8192)
    s += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(s)
}

// Lexical stores relative selection positions locally. Only a text offset
// crosses the network. Names come from the authenticated Go session.
class Selection extends ObservableV2<{ update: () => void }> {
  state: UserState | null = null
  getLocalState() {
    return this.state
  }
  setLocalState(state: UserState | null) {
    this.state = state
  }
  setLocalStateField(field: string, value: unknown) {
    if (this.state) this.state[field] = value
  }
  getStates() {
    return new Map<number, UserState>()
  }
}

type Events = {
  sync: (value: boolean) => void
  status: (value: { status: string }) => void
  update: (value: unknown) => void
  reload: (doc: Y.Doc) => void
  change: () => void
}
const remote = Symbol('remote')
export class RoomProvider extends ObservableV2<Events> implements Provider {
  readonly doc = new Y.Doc()
  readonly awareness = new Selection()
  readonly kind: Kind
  readonly preview = previewToken()
  readonly editToken = new URLSearchParams(location.hash.slice(1)).get('edit') || ''
  private title = this.doc.getText('title')
  private file?: Y.Map<string>
  private key: string
  private url: string
  private account: string
  private queue: Entry[] = []
  private flight: Entry[] = []
  private socket?: WebSocket
  private open = false
  private initialized = false
  private stopped = true
  private blocked = false
  private attempts = 0
  private retry = 0
  private expiry = 0
  private sendTimer = 0
  private run = 0
  private durable = true
  private writes = Promise.resolve()
  private view: View = {
    attachments: [],
    status: 'loading',
    online: 0,
    title: '',
    heading: '',
    role: 'viewer',
    reason: '',
    typing: '',
    cursors: [],
  }

  constructor(id: string, name: string, kind: Kind = 'document') {
    super()
    this.kind = kind
    if (kind === 'presentation') this.doc.getArray('slides')
    if (kind === 'spreadsheet') {
      this.doc.getMap('cells')
      this.doc.getMap('styles')
    }
    this.key = name + '/' + id
    this.url = encodeURIComponent(id)
    this.account = name
    this.doc.on('update', (data: Uint8Array, origin: unknown) => {
      if (origin === remote || this.stopped || !this.initialized || this.view.role === 'viewer')
        return
      this.record(data)
    })
    const updateTitles = () => this.publish(this.readTitles())
    if (kind !== 'document') this.doc.on('afterTransaction', () => this.publish({}))
    else {
      this.file = this.doc.getMap<string>('file')
      this.file.observe(updateTitles)
      this.doc.getMap('titleFormat').observe(() => this.publish({}))
      this.doc.getMap('pageLayout').observe(() => this.publish({}))
    }
    this.title.observe(updateTitles)
  }

  private readTitles() {
    const text = this.title.toString()
    return {
      title: this.file?.get('name') ?? this.file?.get('originalName') ?? text,
      heading: this.file ? text : '',
    }
  }

  subscribe = (fn: () => void) => {
    this.on('change', fn)
    return () => this.off('change', fn)
  }
  snapshot = () => this.view
  private publish(changes: Partial<View>) {
    this.view = { ...this.view, ...changes }
    this.emit('change', [])
  }
  private report() {
    if (this.blocked) return
    this.publish({
      status: !this.initialized
        ? 'loading'
        : !this.open
          ? 'offline'
          : this.queue.length
            ? 'saving'
            : 'saved',
      reason: this.durable ? '' : 'Local storage unavailable. Keep this page open until saved.',
    })
  }
  private record(data: Uint8Array) {
    const entry: Entry = { room: this.key, data }
    this.queue.push(entry)
    this.report()
    // Write ahead of send. A reload between commit and receipt can replay this
    // exact operation, including its original Yjs client ID and clock.
    this.writes = this.writes
      .then(outbox)
      .then(async (db) => {
        try {
          entry.key = await db.add('updates', entry)
        } finally {
          db.close()
        }
      })
      .catch(() => {
        this.durable = false
        entry.key = -1
        this.report()
      })
      .finally(() => this.schedule())
  }
  private schedule() {
    if (this.sendTimer || this.stopped) return
    this.sendTimer = window.setTimeout(() => {
      this.sendTimer = 0
      this.flush()
    }, 65)
  }
  private flush() {
    if (
      this.blocked ||
      !this.open ||
      this.flight.length ||
      !this.queue.length ||
      this.socket?.readyState !== WebSocket.OPEN
    )
      return
    let size = 0
    for (const entry of this.queue) {
      if (entry.key === undefined || size + entry.data.length > 480 * 1024) break
      size += entry.data.length
      this.flight.push(entry)
    }
    if (!this.flight.length) {
      if (this.queue[0]?.key !== undefined)
        this.fail('This edit exceeds the size limit. Copy your work before resetting.')
      return
    }
    const update = Y.mergeUpdates(this.flight.map((e) => e.data))
    this.socket.send(JSON.stringify({ type: 'update', data: base64(update) }))
  }
  private ack() {
    const batch = this.flight
    if (!batch.length) return
    this.queue.splice(0, batch.length)
    this.flight = []
    void outbox()
      .then(async (db) => {
        try {
          const tx = db.transaction('updates', 'readwrite')
          for (const row of batch) if (row.key && row.key > 0) void tx.store.delete(row.key)
          await tx.done
        } finally {
          db.close()
        }
      })
      .catch(() => {
        this.durable = false
        this.report()
      })
    this.report()
    this.schedule()
  }
  private fail(reason: string, lock = false) {
    this.blocked = true
    this.publish({
      status: this.initialized && !lock ? 'failed' : 'unavailable',
      online: 0,
      reason,
      ...(lock ? { title: '', heading: '', role: 'viewer' } : {}),
    })
    this.socket?.close()
  }
  private async restore() {
    try {
      const db = await outbox()
      try {
        this.queue = await db.getAllFromIndex('updates', 'room', this.key)
      } finally {
        db.close()
      }
    } catch {
      this.durable = false
    }
  }
  private lostNetwork = () => {
    this.socket?.close()
  }
  private onlineAgain = () => {
    if (this.stopped || this.blocked || this.open) return
    clearTimeout(this.retry)
    void this.join(++this.run)
  }
  connect() {
    if (!this.stopped) return
    window.addEventListener('offline', this.lostNetwork)
    window.addEventListener('online', this.onlineAgain)
    this.stopped = false
    const run = ++this.run
    this.expiry = window.setInterval(() => {
      const now = Date.now()
      const cursors = this.view.cursors.filter((c) => now - c.time < 6000)
      const typing = cursors.findLast((c) => now - c.time < 1400)?.name || ''
      if (typing !== this.view.typing || cursors.length !== this.view.cursors.length)
        this.publish({ cursors, typing })
    }, 600)
    const start = async () => {
      if (this.preview) {
        try {
          const data = await request('/documents/' + this.url + '/view', {
            method: 'POST',
            body: JSON.stringify({ token: this.preview }),
          })
          if (run !== this.run) return
          if ((data.kind || 'document') !== this.kind) throw Error()
          Y.applyUpdate(this.doc, bytes(data.data), remote)
          this.initialized = true
          this.publish({
            status: 'saved',
            ...this.readTitles(),
            role: 'viewer',
            attachments: data.attachments ?? [],
          })
          this.emit('sync', [true])
        } catch {
          if (run === this.run)
            this.fail('This link is invalid, was revoked, or cannot be reached.', true)
        }
        return
      }
      if (!this.initialized) await this.restore()
      if (run === this.run) void this.join(run)
    }
    void start()
  }
  private async join(run: number) {
    if (this.preview || this.stopped || this.blocked || run !== this.run) return
    if (this.editToken && !/^[a-f0-9]{64}$/.test(this.editToken)) {
      this.fail('This editor link is invalid.', true)
      return
    }
    try {
      const res = await fetch(api + '/documents/' + this.url, {
        signal: AbortSignal.timeout(10000),
        headers: this.editToken ? { 'X-SyncSpace-Edit': this.editToken } : {},
      })
      if (this.stopped || run !== this.run) return
      if (res.status === 401) {
        this.fail('Session expired. Reload to sign in.', true)
        return
      }
      if ([403, 404].includes(res.status)) {
        this.fail(
          this.editToken
            ? 'This editor link is invalid, expired or revoked. Ask the owner for a new link.'
            : 'This document is private. Ask its owner for access.',
          true,
        )
        return
      }
      if (!res.ok) throw Error()
    } catch {
      if (run === this.run) this.reconnect(run)
      return
    }
    // Do not put the editor token in a request URL or an access log.
    const socket = new WebSocket(
      socketURL + '/ws?room=' + this.url,
      this.editToken ? ['syncspace', 'edit.' + this.editToken] : [],
    )
    this.socket = socket
    socket.onmessage = (e) => {
      if (this.stopped || socket !== this.socket || this.blocked) return
      try {
        const msg = JSON.parse(e.data)
        switch (msg.type) {
          case 'state': {
            if ((msg.kind || 'document') !== this.kind) {
              this.fail('Wrong file type. Open the file from your library.', true)
              return
            }
            if (msg.username !== this.account) {
              this.fail('Account changed. Reload to continue.', true)
              return
            }
            const first = !this.initialized
            // Apply one consistent state to Lexical, including any local outbox
            // restored after a page reload. A reconnect merges into the live Y.Doc.
            const state = bytes(msg.data)
            const applyLocal = first && msg.role !== 'viewer' && this.queue.length
            Y.applyUpdate(
              this.doc,
              applyLocal ? Y.mergeUpdates([state, ...this.queue.map((e) => e.data)]) : state,
              remote,
            )
            this.initialized = true
            this.attempts = 0
            this.open = true
            this.publish({
              role: msg.role,
              ...this.readTitles(),
              attachments: msg.attachments ?? [],
            })
            if (msg.role === 'viewer' && this.queue.length) {
              this.fail('Editing access was removed. Pending changes remain on this device.')
              return
            }
            this.emit('status', [{ status: 'connected' }])
            this.emit('sync', [true])
            this.report()
            this.flush()
            break
          }
          case 'attachments':
            this.publish({ attachments: msg.attachments ?? [] })
            break
          case 'users':
            this.publish({
              online: msg.count,
              ...(msg.count === 1 ? { typing: '', cursors: [] } : {}),
            })
            break
          case 'update':
            Y.applyUpdate(this.doc, bytes(msg.data), remote)
            break
          case 'ack':
            this.ack()
            break
          case 'rejected':
            this.fail(
              'The server rejected an unsupported or oversized edit. Copy your work before resetting.',
            )
            break
          case 'cursor': {
            const cursor = {
              id: msg.name,
              name: msg.name,
              offset: msg.position,
              time: Date.now(),
              color: ['#037caf', '#087f73', '#b24363', '#245fbc'][msg.name.charCodeAt(0) % 4],
            }
            this.publish({
              cursors: [...this.view.cursors.filter((c) => c.id !== msg.name), cursor],
              typing: msg.name,
            })
          }
        }
      } catch (error) {
        console.error(error)
        this.fail('Could not synchronize this document. Reload to recover.')
      }
    }
    socket.onclose = () => {
      if (socket !== this.socket) return
      this.reconnect(run)
    }
  }
  private reconnect(run: number) {
    if (this.stopped || this.blocked || run !== this.run) return
    this.open = false
    this.flight = []
    this.publish({ online: 0, cursors: [], typing: '' })
    this.emit('status', [{ status: 'disconnected' }])
    this.report()
    this.retry = window.setTimeout(
      () => this.join(run),
      Math.min(500 * 2 ** this.attempts++, 6000) + Math.random() * 250,
    )
  }
  disconnect() {
    window.removeEventListener('offline', this.lostNetwork)
    window.removeEventListener('online', this.onlineAgain)
    this.stopped = true
    this.run++
    clearTimeout(this.retry)
    clearInterval(this.expiry)
    clearTimeout(this.sendTimer)
    this.sendTimer = 0
    this.socket?.close(1000)
    this.socket = undefined
    this.open = false
    this.flight = []
  }
  cursor(position: number) {
    if (this.open && this.view.role !== 'viewer' && this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: 'cursor', position }))
  }
  rename(value: string) {
    if (!this.initialized || this.blocked || this.view.role === 'viewer') return
    const file = this.file
    if (!file) return this.editText(this.title, value)
    this.doc.transact(() => {
      file.set('name', value)
      file.delete('originalName')
    })
  }
  editHeading(value: string) {
    const file = this.file
    if (!file || !this.initialized || this.blocked || this.view.role === 'viewer') return
    this.doc.transact(() => {
      // Old snapshots have one title for both fields. Preserve it on the
      // first heading edit, without competing with a simultaneous rename.
      if (!file.has('name') && !file.has('originalName'))
        file.set('originalName', this.title.toString().replace(/[\r\n]+/g, ' '))
      this.editText(this.title, value)
    })
  }
  editText(target: Y.Text, value: string) {
    if (!this.initialized || this.blocked || this.view.role === 'viewer') return
    const old = target.toString()
    // Compute the changed interval, keeping unchanged CRDT characters intact.
    const before = Array.from(old),
      after = Array.from(value)
    let left = 0,
      right = 0
    while (left < Math.min(before.length, after.length) && before[left] === after[left]) left++
    while (
      right < Math.min(before.length, after.length) - left &&
      before[before.length - 1 - right] === after[after.length - 1 - right]
    )
      right++
    const index = before.slice(0, left).join('').length
    const removed = before.slice(left, before.length - right).join('').length
    const insert = after.slice(left, after.length - right).join('')
    this.doc.transact(() => {
      if (removed) target.delete(index, removed)
      if (insert) target.insert(index, insert)
    })
  }
  save = async () => {
    this.flush()
    for (let i = 0; i < 100 && this.queue.length && this.open && !this.blocked; i++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    return this.queue.length === 0 && !this.blocked
  }
  unsafeToClose = () => this.queue.some((e) => e.key === undefined || e.key === -1)
  async discard() {
    await this.writes
    const db = await outbox()
    try {
      const tx = db.transaction('updates', 'readwrite')
      const keys = await tx.store.index('room').getAllKeys(this.key)
      for (const key of keys) void tx.store.delete(key)
      await tx.done
    } finally {
      db.close()
    }
    this.queue = []
    location.reload()
  }
}
