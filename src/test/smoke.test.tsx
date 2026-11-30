// Headless smoke test for the React Meopix app: the modal shows on
// first load, the model downloads and saves, a prompt generates a
// sprite message, the download makes a real 4096x4096 png, and a return
// visit loads the saved model with no network fetch.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from 'next-themes'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { engine } from '@/lib/model'
import { pngBlobs, paintedImages } from './setup'

const ortMock = vi.hoisted(() => {
  function spike(n: number, idx: number) {
    const a = new Float32Array(n)
    a[idx] = 10
    return a
  }

  class MockTensor {
    type: string
    data: ArrayLike<number>
    dims: number[]
    constructor(type: string, data: ArrayLike<number>, dims: number[]) {
      this.type = type
      this.data = data
      this.dims = dims
    }
  }

  class MockSession {
    async run(feed: Record<string, unknown>) {
      if (feed.ids) {
        return { txt: new MockTensor('float32', new Float32Array(24 * 384), [1, 24, 384]) }
      }
      if ('k0' in feed) {
        const t = (feed['k0'] as MockTensor).dims[2]
        const out: Record<string, MockTensor> = {
          pal_logits: new MockTensor('float32', spike(4097, 100), [1, 4097]),
          slot_logits: new MockTensor('float32', spike(33, 5), [1, 33]),
        }
        for (let l = 0; l < 12; l++) {
          out['k' + l + '_new'] = new MockTensor(
            'float32',
            new Float32Array(8 * (t + 1) * 64),
            [1, 8, t + 1, 64],
          )
          out['v' + l + '_new'] = new MockTensor(
            'float32',
            new Float32Array(8 * (t + 1) * 64),
            [1, 8, t + 1, 64],
          )
        }
        return out
      }
      return {
        pal_logits: new MockTensor('float32', spike(32 * 4097, 100), [1, 32, 4097]),
        slot_logits: new MockTensor('float32', spike(256 * 33, 5), [1, 256, 33]),
      }
    }
  }

  return {
    Tensor: MockTensor,
    InferenceSession: { create: async () => new MockSession() },
    env: { wasm: { wasmPaths: '', numThreads: 1 } },
  }
})

vi.mock('onnxruntime-web', () => ortMock as unknown as typeof import('onnxruntime-web'))

const fetched: string[] = []

function mockFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    fetched.push(url)
    if (url.endsWith('meopix_decoder_kv.onnx')) {
      return { ok: true, body: null, arrayBuffer: async () => new Uint8Array(1000).buffer }
    }
    if (url.endsWith('meopix_decoder.onnx')) {
      return { ok: true, body: null, arrayBuffer: async () => new Uint8Array(2000).buffer }
    }
    if (url.endsWith('meopix_text_encoder.onnx')) {
      return { ok: true, body: null, arrayBuffer: async () => new Uint8Array(500).buffer }
    }
    if (url.endsWith('word2id.json')) {
      return { ok: true, body: null, json: async () => ({ cute: 10, teal: 20, slime: 30 }) }
    }
    if (url.endsWith('palette.json')) {
      const pal = Array.from({ length: 4097 }, (_, i) => [i % 256, (i * 2) % 256, (i * 3) % 256])
      return { ok: true, body: null, json: async () => pal }
    }
    return { ok: false, status: 404 }
  }) as unknown as typeof fetch
}

function resetIdb(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase('meopix')
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
}

function renderApp() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <App />
    </ThemeProvider>,
  )
}

function composer(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(/Describe your sprite/) as HTMLTextAreaElement
}

describe('Meopix React app', () => {
  beforeEach(async () => {
    mockFetch()
    fetched.length = 0
    pngBlobs.length = 0
    paintedImages.length = 0
    localStorage.clear()
    engine.reset()
    await resetIdb()
  })

  afterEach(() => {
    cleanup()
  })

  it('first visit: modal shows, download saves the model, composer unlocks', async () => {
    renderApp()

    // the unclosable download modal appears once the stored load finds nothing
    await screen.findByText('Download the model to start', {}, { timeout: 10000 })
    expect(composer()).toBeDisabled()

    // download the model through the modal button
    fireEvent.click(screen.getByRole('button', { name: /^download$/i }))

    await waitFor(() => expect(composer()).not.toBeDisabled(), { timeout: 15000 })
    // the modal unmounts after its exit animation
    await waitFor(() => expect(screen.queryByText('Download the model to start')).toBeNull(), {
      timeout: 5000,
    })
    expect(fetched.some((u) => u.endsWith('meopix_text_encoder.onnx'))).toBe(true)
    expect(fetched.some((u) => u.endsWith('meopix_decoder_kv.onnx'))).toBe(true)

    // the files are now in IndexedDB under the same keys as the old site
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('meopix', 1)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const get = (key: string) =>
      new Promise<unknown>((resolve, reject) => {
        const req = db.transaction('models', 'readonly').objectStore('models').get(key)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    expect(await get('text_encoder')).toBeDefined()
    expect(await get('decoder_kv')).toBeDefined()
    expect(await get('word2id')).toBeDefined()
    expect(await get('palette')).toBeDefined()
    expect(await get('meta')).toBeDefined()
    db.close()
  })

  it('generates a sprite message and downloads a real 4096x4096 png', async () => {
    renderApp()
    await screen.findByText('Download the model to start', {}, { timeout: 10000 })
    fireEvent.click(screen.getByRole('button', { name: /^download$/i }))
    await waitFor(() => expect(composer()).not.toBeDisabled(), { timeout: 15000 })

    fireEvent.change(composer(), { target: { value: 'cute teal slime' } })
    fireEvent.click(screen.getByRole('button', { name: /send prompt/i }))

    // the user bubble appears right away (the header title shows it too)
    const bubbles = await screen.findAllByText('cute teal slime')
    expect(bubbles.length).toBeGreaterThan(0)

    // the sprite message finishes: its download button appears
    const downloadBtn = await screen.findByRole('button', { name: /^download$/i }, { timeout: 30000 })

    // the sprite was painted live, with real filled pixels
    expect(paintedImages.length).toBeGreaterThan(0)
    const last = paintedImages[paintedImages.length - 1]
    let filled = 0
    for (let i = 0; i < 256; i++) if (last.data[i * 4 + 3] === 255) filled++
    expect(filled).toBeGreaterThan(100)

    // downloading the sprite makes a 4096x4096 png blob
    fireEvent.click(downloadBtn)
    await waitFor(() => expect(pngBlobs.length).toBeGreaterThan(0))
    expect(pngBlobs[pngBlobs.length - 1]).toEqual({ width: 4096, height: 4096 })
  })

  it('return visit: saved model loads with zero model fetches, no modal', async () => {
    // seed the store with a real download first
    renderApp()
    await screen.findByText('Download the model to start', {}, { timeout: 10000 })
    fireEvent.click(screen.getByRole('button', { name: /^download$/i }))
    await waitFor(() => expect(composer()).not.toBeDisabled(), { timeout: 15000 })
    cleanup()

    // fresh page load, same device storage
    fetched.length = 0
    localStorage.clear()
    engine.reset()
    renderApp()

    await waitFor(() => expect(composer()).not.toBeDisabled(), { timeout: 15000 })
    expect(screen.queryByText('Download the model to start')).toBeNull()
    expect(fetched.filter((u) => u.endsWith('.onnx'))).toHaveLength(0)
  })
})
