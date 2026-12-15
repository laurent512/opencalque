import { useEffect, useRef } from 'react'

/**
 * Something drawn in the next frame, with the latest of what it was handed: `later(draw)` asks
 * for it, `later(null)` takes it back. A change in every frame still draws in every frame. Asking
 * for a frame at each change and giving the last one back drew nothing while something changed
 * it in every frame: walking with a key held moves the eye in a frame of its own, asked for
 * before, which gave back the frame the view was to be drawn in, frame after frame (the owner saw
 * the keys walk nowhere, and the view jump once they were let go).
 */
export function useNextFrame(): (draw: (() => void) | null) => void {
  const next = useRef<(() => void) | null>(null)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return (draw) => {
    next.current = draw
    if (!draw || frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const now = next.current
      next.current = null
      now?.()
    })
  }
}
