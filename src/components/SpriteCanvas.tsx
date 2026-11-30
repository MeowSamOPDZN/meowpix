// A 16x16 canvas the engine paints into live while a sprite grows.
// The parent drives it through a ref so generation never re-renders React.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { engine } from '@/lib/model'

export interface SpriteCanvasHandle {
  paint: (pal: ArrayLike<number | bigint>, slot: ArrayLike<number | bigint>) => void
}

interface SpriteCanvasProps {
  pal?: number[] | null
  slot?: number[] | null
  className?: string
}

const SpriteCanvas = forwardRef<SpriteCanvasHandle, SpriteCanvasProps>(function SpriteCanvas(
  { pal, slot, className },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useImperativeHandle(ref, () => ({
    paint(p: ArrayLike<number | bigint>, s: ArrayLike<number | bigint>) {
      engine.paintSprite(canvasRef.current?.getContext('2d') ?? null, p, s)
    },
  }))

  // repaint the finished sprite whenever its data changes
  useEffect(() => {
    if (pal && slot) engine.paintSprite(canvasRef.current?.getContext('2d') ?? null, pal, slot)
  }, [pal, slot])

  return (
    <canvas
      ref={canvasRef}
      width={16}
      height={16}
      className={`pixelated ${className ?? ''}`}
      aria-label="Pixel sprite preview"
    />
  )
})

export default SpriteCanvas
