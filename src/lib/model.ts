// The Meopix engine: PixelQuill ONNX generation, ported from the
// single-file site. Nothing about the model setup changed here — same
// files, same IndexedDB store, same KV loop, same 4096px download.
import * as ort from 'onnxruntime-web'

// load the ORT wasm runtime from the jsdelivr CDN instead of bundling
// the 29 MB file, so the deploy stays small. Same version as package.json.
// the guards are for the test mock, which may not have env at all.
try {
  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
    // let wasm use every core the phone has; without this it runs one thread
    // and a sprite takes minutes instead of seconds
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
    ort.env.wasm.numThreads = Math.max(1, Math.min(cores, 4))
  }
} catch {
  /* single thread then */
}

// one place for the model files, change it here and it changes everywhere
export const MODEL_BASE_URL =
  'https://huggingface.co/Meowqara/meopix-1-onnx/resolve/main'
export const CFG = 3.0
export const TEMP = 1.0
export const TOTAL_POSITIONS = 289

// keep the downloaded model files in IndexedDB so a returning visit
// loads them from the device instead of downloading again. The phone
// clears its HTTP cache often, this store sticks around. Same database,
// store and keys as the old site, so a model saved by the old site
// still loads here with no re-download.
const IDB_NAME = 'meopix'
const IDB_STORE = 'models'
const IDB_VERSION = 1

export function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null
}

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(IDB_NAME, IDB_VERSION)
    } catch (e) {
      reject(e)
      return
    }
    req.onupgradeneeded = () => {
      try {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE)
        }
      } catch {
        /* store already there */
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('indexeddb open failed'))
  })
}

function idbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let req: IDBRequest
    try {
      req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key)
    } catch (e) {
      reject(e)
      return
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('indexeddb get failed'))
  })
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    let req: IDBRequest
    try {
      req = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(value, key)
    } catch (e) {
      reject(e)
      return
    }
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error || new Error('indexeddb put failed'))
  })
}

function idbDelete(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).delete(key)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

// save the model files after a download so the next visit skips it.
// a failure here never blocks anything, downloading still worked.
async function storeModelFiles(
  encBuf: Uint8Array,
  decBuf: Uint8Array,
  useKV: boolean,
  word2id: Record<string, number>,
  palette: number[][],
): Promise<boolean> {
  if (!idbAvailable()) return false
  try {
    const db = await idbOpen()
    try {
      await idbPut(db, 'text_encoder', encBuf)
      if (useKV) {
        await idbPut(db, 'decoder_kv', decBuf)
        await idbDelete(db, 'decoder_full')
      } else {
        await idbPut(db, 'decoder_full', decBuf)
        await idbDelete(db, 'decoder_kv')
      }
      await idbPut(db, 'word2id', word2id)
      await idbPut(db, 'palette', palette)
      await idbPut(db, 'meta', { decoder: useKV ? 'kv' : 'full', savedAt: Date.now() })
    } finally {
      try {
        db.close()
      } catch {
        /* already closed */
      }
    }
    return true
  } catch (e) {
    console.warn('could not save model for offline use', e)
    return false
  }
}

// fetch a file with byte progress, falls back to one shot when streaming is missing
async function fetchWithProgress(
  url: string,
  onChunk: (got: number) => void,
): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('download failed: ' + url + ' (' + res.status + ')')
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = await res.arrayBuffer()
    onChunk(buf.byteLength)
    return new Uint8Array(buf)
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const step = await reader.read()
    if (step.done) break
    chunks.push(step.value)
    received += step.value.length
    onChunk(received)
  }
  const out = new Uint8Array(received)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

// tokenize exactly like sample.py: lowercase, [a-z0-9] words, max 22,
// BOS 1, then word ids, EOS 2, PAD 0, unknown words get UNK 3
export function tokenize(prompt: string, word2id: Record<string, number>): BigInt64Array {
  const words = prompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .slice(0, 22)
  const ids = new BigInt64Array(24)
  ids[0] = 1n
  let pos = 1
  for (const w of words) {
    const id = word2id[w]
    ids[pos] = BigInt(id === undefined ? 3 : id)
    pos++
  }
  ids[pos] = 2n
  return ids
}

function blankIds(): BigInt64Array {
  const ids = new BigInt64Array(24)
  ids[0] = 1n
  ids[1] = 2n
  return ids
}

// guided sampling: lu + cfg * (ln - lu), temperature, softmax, draw one index
export function sampleGuided(ln: ArrayLike<number>, lu: ArrayLike<number>): number {
  const n = ln.length
  const guided = new Float32Array(n)
  let max = -Infinity
  for (let k = 0; k < n; k++) {
    const g = lu[k] + CFG * (ln[k] - lu[k])
    guided[k] = g
    if (g > max) max = g
  }
  const probs = new Float32Array(n)
  let sum = 0
  for (let k = 0; k < n; k++) {
    const p = Math.exp((guided[k] - max) / TEMP)
    probs[k] = p
    sum += p
  }
  let r = Math.random() * sum
  for (let k = 0; k < n; k++) {
    r -= probs[k]
    if (r <= 0) return k
  }
  return n - 1
}

function tensorI64(arr: BigInt64Array, dims: number[]): ort.Tensor {
  return new ort.Tensor('int64', arr, dims)
}

function sliceRow(data: ArrayLike<number>, row: number, width: number): Float32Array {
  return Float32Array.from(data as ArrayLike<number>).slice(row * width, (row + 1) * width)
}

export interface SpriteData {
  prompt: string
  pal: number[]
  slot: number[]
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'sprite'
  )
}

export const fmtMB = (n: number): string =>
  (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB'

export interface DownloadProgress {
  loaded: number
  total: number
  label: string
}

export class MeopixEngine {
  encSession: ort.InferenceSession | null = null
  decSession: ort.InferenceSession | null = null
  useKV = false
  word2id: Record<string, number> | null = null
  palette: number[][] | null = null
  provider: string | null = null
  modelReady = false
  downloading = false
  generating = false

  // drop the in-memory sessions (IndexedDB is untouched); used by
  // tests to simulate a fresh page load with the same saved files
  reset(): void {
    this.encSession = null
    this.decSession = null
    this.useKV = false
    this.word2id = null
    this.palette = null
    this.provider = null
    this.modelReady = false
    this.downloading = false
    this.generating = false
  }

  // paint a 16x16 sprite into any canvas, slot 0 is transparent
  paintSprite(ctx: CanvasRenderingContext2D | null, pal: ArrayLike<number | bigint>, slot: ArrayLike<number | bigint>): void {
    if (!ctx || !this.palette) return
    const img = ctx.createImageData(16, 16)
    for (let i = 0; i < 256; i++) {
      const s = Number(slot[i])
      const o = i * 4
      if (s === 0) {
        img.data[o + 3] = 0
        continue
      }
      const c = this.palette[Number(pal[s - 1])] || [0, 0, 0]
      img.data[o] = c[0]
      img.data[o + 1] = c[1]
      img.data[o + 2] = c[2]
      img.data[o + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }

  // the download is always a real 4096x4096 png: the 16x16 sprite scaled
  // up with smoothing off, so every pixel stays a crisp block
  async makePngBlob(sprite: SpriteData): Promise<Blob | null> {
    const off = document.createElement('canvas')
    off.width = 4096
    off.height = 4096
    const octx = off.getContext('2d')
    if (!octx) return null
    octx.imageSmoothingEnabled = false
    const tmp = document.createElement('canvas')
    tmp.width = 16
    tmp.height = 16
    this.paintSprite(tmp.getContext('2d'), sprite.pal, sprite.slot)
    octx.drawImage(tmp, 0, 0, 4096, 4096)
    return new Promise((resolve) => {
      if (typeof off.toBlob === 'function') off.toBlob((b) => resolve(b), 'image/png')
      else resolve(null)
    })
  }

  downloadPng(sprite: SpriteData): void {
    void this.makePngBlob(sprite).then((blob) => {
      if (!blob) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'meopix-' + slugify(sprite.prompt) + '.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    })
  }

  // WASM first, WebGPU second. The old site ran ORT 1.17 where WebGPU
  // never engaged on the phone, so it always used WASM and was fast.
  // The rebuild uses ORT 1.31 where WebGPU does engage — but for this
  // tiny model each step syncs the logits back to the CPU, and that
  // per-step WebGPU overhead makes it slower than multithreaded WASM.
  // When the decoder is the kv one, each provider also has to survive
  // one real kv step with an empty cache before it counts, so a session
  // that cannot run the step falls back instead of breaking later
  private async createSessions(
    encBuf: Uint8Array,
    decBuf: Uint8Array,
    useKV: boolean,
  ): Promise<{ enc: ort.InferenceSession; dec: ort.InferenceSession; provider: string }> {
    let lastErr: unknown = null
    for (const provider of ['wasm', 'webgpu']) {
      try {
        const enc = await ort.InferenceSession.create(encBuf, { executionProviders: [provider] })
        const dec = await ort.InferenceSession.create(decBuf, { executionProviders: [provider] })
        if (useKV) {
          const dummyTxt = new ort.Tensor('float32', new Float32Array(24 * 384), [1, 24, 384])
          await this.kvStep(dec, dummyTxt, 0, 0, 0, this.emptyCache())
        }
        return { enc, dec, provider }
      } catch (e) {
        lastErr = e
      }
    }
    throw lastErr || new Error('could not start the model')
  }

  async download(onProgress: (p: DownloadProgress) => void): Promise<void> {
    if (this.downloading || this.modelReady) return
    this.downloading = true
    let total = 257913227
    let loaded = 0
    try {
      const encBuf = await fetchWithProgress(MODEL_BASE_URL + '/meopix_text_encoder.onnx', (got) =>
        onProgress({ loaded: loaded + got, total, label: 'Downloading text encoder…' }),
      )
      loaded += encBuf.length
      // try the kv decoder first, it makes generation much faster; the
      // full decoder is the fallback if it is missing or will not run
      let decBuf: Uint8Array | null = null
      let useKV = false
      try {
        decBuf = await fetchWithProgress(MODEL_BASE_URL + '/meopix_decoder_kv.onnx', (got) =>
          onProgress({ loaded: loaded + got, total, label: 'Downloading decoder…' }),
        )
        useKV = true
      } catch (e) {
        console.warn('kv decoder download failed, using the full decoder', e)
        decBuf = await fetchWithProgress(MODEL_BASE_URL + '/meopix_decoder.onnx', (got) =>
          onProgress({ loaded: loaded + got, total, label: 'Downloading decoder…' }),
        )
      }
      loaded += decBuf.length
      total = encBuf.length + decBuf.length + 142157 + 61610
      let sessions: { enc: ort.InferenceSession; dec: ort.InferenceSession; provider: string }
      try {
        sessions = await this.createSessions(encBuf, decBuf, useKV)
      } catch (e) {
        if (!useKV) throw e
        console.warn('kv decoder would not run, using the full decoder', e)
        useKV = false
        loaded = encBuf.length
        decBuf = await fetchWithProgress(MODEL_BASE_URL + '/meopix_decoder.onnx', (got) =>
          onProgress({ loaded: loaded + got, total, label: 'Downloading decoder…' }),
        )
        loaded += decBuf.length
        total = loaded + 142157 + 61610
        sessions = await this.createSessions(encBuf, decBuf, false)
      }
      onProgress({ loaded, total, label: 'Downloading word list…' })
      const word2id = (await (await fetch(MODEL_BASE_URL + '/word2id.json')).json()) as Record<string, number>
      loaded += 142157
      onProgress({ loaded, total, label: 'Downloading palette…' })
      const palette = (await (await fetch(MODEL_BASE_URL + '/palette.json')).json()) as number[][]
      loaded += 61610
      onProgress({ loaded: total, total, label: 'Starting the model…' })
      // keep the files on the device so the next visit skips the download
      await storeModelFiles(encBuf, decBuf, useKV, word2id, palette)
      this.encSession = sessions.enc
      this.decSession = sessions.dec
      this.useKV = useKV
      this.word2id = word2id
      this.palette = palette
      this.provider = sessions.provider
      this.modelReady = true
      this.downloading = false
    } catch (err) {
      this.downloading = false
      throw err
    }
  }

  // try to start the model from the files saved on the device. Returns
  // true when the model is ready and the modal can stay closed, false
  // when anything is missing or broken, and then the modal stays up and
  // the normal download runs instead.
  async loadStored(): Promise<boolean> {
    if (!idbAvailable() || this.downloading || this.modelReady) return false
    // mark it busy so a tap on Download while this runs cannot start
    // a second download in parallel
    this.downloading = true
    try {
      const db = await idbOpen()
      let encBuf: unknown
      let decKVBuf: unknown
      let decFullBuf: unknown
      let word2id: unknown
      let palette: unknown
      try {
        ;[encBuf, decKVBuf, decFullBuf, word2id, palette] = await Promise.all([
          idbGet(db, 'text_encoder'),
          idbGet(db, 'decoder_kv'),
          idbGet(db, 'decoder_full'),
          idbGet(db, 'word2id'),
          idbGet(db, 'palette'),
        ])
      } finally {
        try {
          db.close()
        } catch {
          /* already closed */
        }
      }
      if (!encBuf || !word2id || !palette || (!decKVBuf && !decFullBuf)) return false
      const enc = new Uint8Array(encBuf as ArrayBuffer)
      // kv first, same as the download path; if its probe step fails,
      // try the saved full decoder before giving up
      let sessions: { enc: ort.InferenceSession; dec: ort.InferenceSession; provider: string } | null = null
      let useKV = false
      if (decKVBuf) {
        try {
          sessions = await this.createSessions(enc, new Uint8Array(decKVBuf as ArrayBuffer), true)
          useKV = true
        } catch (e) {
          console.warn('saved kv decoder would not run, trying the saved full decoder', e)
          sessions = null
        }
      }
      if (!sessions && decFullBuf) {
        sessions = await this.createSessions(enc, new Uint8Array(decFullBuf as ArrayBuffer), false)
        useKV = false
      }
      if (!sessions) return false
      this.encSession = sessions.enc
      this.decSession = sessions.dec
      this.useKV = useKV
      this.word2id = word2id as Record<string, number>
      this.palette = palette as number[][]
      this.provider = sessions.provider
      this.modelReady = true
      return true
    } catch (e) {
      console.warn('could not load saved model, will download instead', e)
      return false
    } finally {
      this.downloading = false
    }
  }

  // one empty kv cache: 12 layers, k and v each, [1, 8, 0, 64]
  private emptyCache(): ort.Tensor[] {
    const cache: ort.Tensor[] = []
    for (let l = 0; l < 12; l++) {
      cache.push(new ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64]))
      cache.push(new ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64]))
    }
    return cache
  }

  // one kv step: feed the current token and the caches, get back the
  // logits for the token this position predicts plus the grown caches
  private async kvStep(
    session: ort.InferenceSession,
    txt: ort.Tensor,
    tok: number,
    kind: number,
    pos: number,
    cache: ort.Tensor[],
  ): Promise<{ pal: ArrayLike<number>; slot: ArrayLike<number>; cache: ort.Tensor[] }> {
    const feed: Record<string, ort.Tensor> = {
      txt,
      tok: tensorI64(new BigInt64Array([BigInt(tok)]), [1]),
      kind: tensorI64(new BigInt64Array([BigInt(kind)]), [1]),
      pos: tensorI64(new BigInt64Array([BigInt(pos)]), [1]),
    }
    for (let l = 0; l < 12; l++) {
      feed['k' + l] = cache[2 * l]
      feed['v' + l] = cache[2 * l + 1]
    }
    const out = await session.run(feed)
    const next: ort.Tensor[] = []
    for (let l = 0; l < 12; l++) {
      next.push(out['k' + l + '_new'] as ort.Tensor)
      next.push(out['v' + l + '_new'] as ort.Tensor)
    }
    return {
      pal: (out.pal_logits as ort.Tensor).data as Float32Array,
      slot: (out.slot_logits as ort.Tensor).data as Float32Array,
      cache: next,
    }
  }

  // the kv loop: 289 steps per guidance pass, one position at a time,
  // cond and uncond caches advance together; same CFG 3.0 math as before
  private async generateKV(
    txt: ort.Tensor,
    txtBlank: ort.Tensor,
    pal: BigInt64Array,
    slot: BigInt64Array,
    onStep: (done: number) => void,
    onPaint: (pal: BigInt64Array, slot: BigInt64Array) => void,
    signal: { cancelled: boolean },
  ): Promise<void> {
    if (!this.decSession) throw new Error('decoder not ready')
    let cacheN = this.emptyCache()
    let cacheU = this.emptyCache()
    let done = 0
    for (let i = 0; i < 32; i++) {
      const tok = i === 0 ? 0 : Number(pal[i - 1])
      const kind = i === 0 ? 0 : 1
      const rn = await this.kvStep(this.decSession, txt, tok, kind, i, cacheN)
      const ru = await this.kvStep(this.decSession, txtBlank, tok, kind, i, cacheU)
      cacheN = rn.cache
      cacheU = ru.cache
      pal[i] = BigInt(sampleGuided(rn.pal, ru.pal))
      done++
      onStep(done)
      if (signal.cancelled) return
      await new Promise((r) => requestAnimationFrame(r))
    }
    // position 32 is pal[31]: no token to sample, it only joins the cache
    cacheN = (await this.kvStep(this.decSession, txt, Number(pal[31]), 1, 32, cacheN)).cache
    cacheU = (await this.kvStep(this.decSession, txtBlank, Number(pal[31]), 1, 32, cacheU)).cache
    for (let j = 0; j < 256; j++) {
      const tok = j === 0 ? 0 : Number(slot[j - 1])
      const kind = j === 0 ? 2 : 3
      const rn = await this.kvStep(this.decSession, txt, tok, kind, 33 + j, cacheN)
      const ru = await this.kvStep(this.decSession, txtBlank, tok, kind, 33 + j, cacheU)
      cacheN = rn.cache
      cacheU = ru.cache
      slot[j] = BigInt(sampleGuided(rn.slot, ru.slot))
      done++
      onStep(done)
      onPaint(pal, slot)
      if (signal.cancelled) return
      await new Promise((r) => requestAnimationFrame(r))
    }
  }

  // the original full-forward loop, kept as the fallback: 32 palette +
  // 256 pixel positions, two decoder calls each, 576 calls per sprite
  private async generateFull(
    txt: ort.Tensor,
    txtBlank: ort.Tensor,
    pal: BigInt64Array,
    slot: BigInt64Array,
    onStep: (done: number) => void,
    onPaint: (pal: BigInt64Array, slot: BigInt64Array) => void,
    signal: { cancelled: boolean },
  ): Promise<void> {
    if (!this.decSession) throw new Error('decoder not ready')
    const zeroSlot = new BigInt64Array(256)
    let done = 0
    for (let i = 0; i < 32; i++) {
      const outN = await this.decSession.run({
        txt,
        pal: tensorI64(pal, [1, 32]),
        slot: tensorI64(zeroSlot, [1, 256]),
      })
      const outU = await this.decSession.run({
        txt: txtBlank,
        pal: tensorI64(pal, [1, 32]),
        slot: tensorI64(zeroSlot, [1, 256]),
      })
      pal[i] = BigInt(
        sampleGuided(
          sliceRow((outN.pal_logits as ort.Tensor).data as Float32Array, i, 4097),
          sliceRow((outU.pal_logits as ort.Tensor).data as Float32Array, i, 4097),
        ),
      )
      done++
      onStep(done)
      if (signal.cancelled) return
      await new Promise((r) => requestAnimationFrame(r))
    }
    for (let j = 0; j < 256; j++) {
      const outN = await this.decSession.run({
        txt,
        pal: tensorI64(pal, [1, 32]),
        slot: tensorI64(slot, [1, 256]),
      })
      const outU = await this.decSession.run({
        txt: txtBlank,
        pal: tensorI64(pal, [1, 32]),
        slot: tensorI64(slot, [1, 256]),
      })
      slot[j] = BigInt(
        sampleGuided(
          sliceRow((outN.slot_logits as ort.Tensor).data as Float32Array, j, 33),
          sliceRow((outU.slot_logits as ort.Tensor).data as Float32Array, j, 33),
        ),
      )
      done++
      onStep(done)
      onPaint(pal, slot)
      if (signal.cancelled) return
      await new Promise((r) => requestAnimationFrame(r))
    }
  }

  // one generation: returns the finished sprite, or null when cancelled
  async generate(
    prompt: string,
    hooks: {
      onStep: (done: number) => void
      onPaint: (pal: BigInt64Array, slot: BigInt64Array) => void
      signal: { cancelled: boolean }
    },
  ): Promise<SpriteData | null> {
    if (!this.encSession || !this.word2id) throw new Error('model not ready')
    this.generating = true
    try {
      const condIds = tokenize(prompt, this.word2id)
      const txt = (await this.encSession.run({ ids: tensorI64(condIds, [1, 24]) })).txt as ort.Tensor
      const txtBlank = (await this.encSession.run({ ids: tensorI64(blankIds(), [1, 24]) })).txt as ort.Tensor
      const pal = new BigInt64Array(32)
      const slot = new BigInt64Array(256)
      if (this.useKV) {
        await this.generateKV(txt, txtBlank, pal, slot, hooks.onStep, hooks.onPaint, hooks.signal)
      } else {
        await this.generateFull(txt, txtBlank, pal, slot, hooks.onStep, hooks.onPaint, hooks.signal)
      }
      if (hooks.signal.cancelled) return null
      return { prompt, pal: Array.from(pal, Number), slot: Array.from(slot, Number) }
    } finally {
      this.generating = false
    }
  }
}

// one shared engine for the app
export const engine = new MeopixEngine()
