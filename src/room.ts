import type { Packet, Seat } from './contracts'

interface Handlers {
  peer: (present: boolean) => void
  packet: (p: Packet) => void
  close: (reason: string) => void
}

interface Connection {
  seat: Seat
  code: string
  links: string[]
  selfSigned: boolean
}

/**
 * Connect to the production page's origin. Pass the code from #join=… or
 * manual entry to join; omit it to host locally. A host with no LAN links
 * can still accept a guest on loopback. Send the current profile (face null
 * unless explicitly shared) on each peer(true), plus stage from the host.
 * Send only while paired: nothing is queued for the next guest.
 * Failures during connection reject; later disconnects call handlers.close.
 */
export class Room {
  private socket?: WebSocket
  private cancel?: (reason?: string) => void
  private paired = false

  constructor(private readonly handlers: Handlers) {}

  async connect(code?: string): Promise<Connection> {
    this.close()
    const key = code === undefined ? null : code.trim().toUpperCase()
    if (key !== null && !/^[A-Z0-9]{6}$/.test(key)) throw Error('Enter a six-character room code.')
    const url = new URL('/room', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(url.href)
    this.socket = ws
    return new Promise((resolve, reject) => {
      let connected = false
      const fail = (reason: string) => {
        if (this.socket !== ws) return
        this.disconnect(reason)
        if (connected) this.handlers.close(reason)
      }
      const timeout = setTimeout(() => fail('Room connection timed out.'), 12000)
      this.cancel = (reason = 'Connection cancelled.') => {
        clearTimeout(timeout)
        if (!connected) reject(Error(reason))
      }
      ws.onopen = () => ws.send(JSON.stringify({ t: 'connect', code: key }))
      ws.onerror = () => fail('Room service unavailable. Use the game server started with npm start.')
      ws.onclose = e => fail(e.reason || 'Room disconnected.')
      ws.onmessage = e => {
        let p
        try { p = JSON.parse(e.data) }
        catch { return fail('Invalid room response.') }
        if (!connected) {
          if (p?.t !== 'connected') return fail('Invalid room response.')
          clearTimeout(timeout)
          connected = true
          resolve({ seat: p.seat, code: p.code, links: p.links, selfSigned: p.selfSigned })
        } else if (p.t === 'peer') {
          this.paired = p.present
          this.handlers.peer(p.present)
        } else {
          this.handlers.packet(p)
        }
      }
    })
  }

  send(p: Packet): void {
    const ws = this.socket
    if (!this.paired || !ws || ws.readyState !== WebSocket.OPEN) return
    if (ws.bufferedAmount > 512 * 1024) {
      this.close()
      this.handlers.close('Room connection too slow.')
      return
    }
    ws.send(JSON.stringify(p))
  }

  close(): void {
    this.disconnect()
  }

  private disconnect(reason?: string): void {
    const ws = this.socket
    if (!ws) return
    this.socket = undefined
    this.paired = false
    this.cancel?.(reason)
    this.cancel = undefined
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
    ws.close()
  }
}
