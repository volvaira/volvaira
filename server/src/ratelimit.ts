// Sliding-window rate limiter kept in memory (one process). take(key) records a hit only when it is allowed.
export class RateLimiter {
  private hits = new Map<string, number[]>()
  readonly limit: number
  readonly windowMs: number
  private now: () => number
  constructor(limit: number, windowMs: number, now: () => number = Date.now) { this.limit = limit; this.windowMs = windowMs; this.now = now }

  /** Seconds until the next hit is allowed for this key (0 = allowed now). */
  retryAfter(key: string): number {
    const list = this.prune(key)
    if (list.length < this.limit) return 0
    return Math.max(1, Math.ceil((list[0] + this.windowMs - this.now()) / 1000))
  }

  take(key: string): { ok: boolean; remaining: number; retryAfter: number } {
    const list = this.prune(key)
    if (list.length >= this.limit) return { ok: false, remaining: 0, retryAfter: this.retryAfter(key) }
    list.push(this.now())
    this.hits.set(key, list)
    return { ok: true, remaining: this.limit - list.length, retryAfter: 0 }
  }

  private prune(key: string): number[] {
    const cutoff = this.now() - this.windowMs
    const list = (this.hits.get(key) || []).filter((t) => t > cutoff)
    if (list.length) this.hits.set(key, list); else this.hits.delete(key)
    if (this.hits.size > 50_000) this.sweep(cutoff)
    return list
  }

  private sweep(cutoff: number) {
    for (const [k, v] of this.hits) if (!v.some((t) => t > cutoff)) this.hits.delete(k)
  }
}
