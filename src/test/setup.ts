// jsdom gaps the app needs: matchMedia, observers, scrolling, and a
// fake 2d canvas context (jsdom has no real canvas).
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'

// beUI's text morph reads the element's transform matrix
class DOMMatrixStub {
  m41 = 0
  m42 = 0
  constructor(init?: string) {
    if (typeof init === 'string') {
      const m = init.match(/matrix\(([^)]+)\)/)
      if (m) {
        const parts = m[1].split(',').map(Number)
        this.m41 = parts[4] ?? 0
        this.m42 = parts[5] ?? 0
      }
    }
  }
}

globalThis.DOMMatrixReadOnly = DOMMatrixStub as unknown as typeof DOMMatrixReadOnly
globalThis.DOMMatrix = DOMMatrixStub as unknown as typeof DOMMatrix

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = NoopObserver as unknown as typeof ResizeObserver
globalThis.IntersectionObserver = NoopObserver as unknown as typeof IntersectionObserver

Element.prototype.scrollTo = () => {}
Element.prototype.scrollIntoView = () => {}

// record every png blob the app makes, with the canvas size it came from
export const pngBlobs: { width: number; height: number }[] = []
// every image painted into any canvas, for the filled-pixel checks
export const paintedImages: { data: Uint8ClampedArray }[] = []

const getContextStub = function (this: HTMLCanvasElement, type: string) {
  if (type !== '2d') return null
  return {
    canvas: this,
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    putImageData: (img: { data: Uint8ClampedArray }) => {
      paintedImages.push({ data: img.data })
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    drawImage: () => {},
    clearRect: () => {},
    fillRect: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    moveTo: () => {},
    lineTo: () => {},
    setTransform: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    measureText: () => ({ width: 0 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: () => {},
    strokeText: () => {},
  } as unknown as CanvasRenderingContext2D
}

HTMLCanvasElement.prototype.getContext = getContextStub as unknown as typeof HTMLCanvasElement.prototype.getContext

HTMLCanvasElement.prototype.toBlob = function (cb: (b: Blob | null) => void) {
  pngBlobs.push({
    width: (this as HTMLCanvasElement).width,
    height: (this as HTMLCanvasElement).height,
  })
  cb(new Blob(['png'], { type: 'image/png' }))
}

URL.createObjectURL = () => 'blob:mock'
URL.revokeObjectURL = () => {}
