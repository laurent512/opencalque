import { useState, type ReactNode } from 'react'
import { Hand, Maximize, PersonStanding, Rotate3d, ZoomIn, ZoomOut } from 'lucide-react'
import { t } from '../i18n'
import type { useWalking } from './walking'

/*
 * The bar a 3D view is moved from, under a viewpoint's frame gone into or at the foot of the page's
 * 3D (`Stage3D`): what a drag does, turn round what is in the middle of the view or move where it
 * stands (the owner's choice: looking around from where it stands, the first thing a drag did, could
 * not be told from moving; walking looks around), coming nearer or going further, seeing it all
 * again, and the stickman that walks.
 */

/** What a drag in a 3D view does. */
export type Drag = 'orbit' | 'pan'
/** What a drag did last, while the drawing is open, in every view alike. */
let lastDrag: Drag = 'orbit'

/**
 * What a drag does (`drag`, as the bar says), what a press held now does in its place (`held`: the
 * middle button, or Shift, moves), shown on the bar for as long as it is held, and the two together
 * (`doing`).
 */
export function useDrag() {
  const [drag, setDragState] = useState<Drag>(lastDrag)
  const setDrag = (to: Drag) => {
    lastDrag = to
    setDragState(to)
  }
  const [held, setHeld] = useState<Drag | null>(null)
  return { drag, setDrag, held, setHeld, doing: held ?? drag }
}

export function NavBar(props: { doing: Drag; setDrag: (to: Drag) => void; zoom: (by: 1 | -1) => void; seeAll: () => void; stickman: ReturnType<ReturnType<typeof useWalking>['stickman']>; className?: string; children?: ReactNode }) {
  const { doing, setDrag, zoom, seeAll } = props
  return (
    <div className={`floating-bar view-nav${props.className ? ` ${props.className}` : ''}`} role="toolbar" aria-label={t('Moving in the view')} onPointerDown={(e) => e.stopPropagation()}>
      {(
        [
          ['orbit', <Rotate3d size={16} />, t('Turn round what is in the middle (drag)')],
          ['pan', <Hand size={16} />, t('Move (drag, or drag with the middle button or Shift)')],
        ] as const
      ).map(([does, icon, title]) => (
        <button key={does} type="button" className={`icon-button${doing === does ? ' active' : ''}`} title={title} aria-label={title} aria-pressed={doing === does} onClick={() => setDrag(does)}>
          {icon}
        </button>
      ))}
      <hr />
      <button type="button" className="icon-button" title={t('Zoom in (wheel)')} aria-label={t('Zoom in (wheel)')} onClick={() => zoom(1)}>
        <ZoomIn size={16} />
      </button>
      <button type="button" className="icon-button" title={t('Zoom out (wheel)')} aria-label={t('Zoom out (wheel)')} onClick={() => zoom(-1)}>
        <ZoomOut size={16} />
      </button>
      <button type="button" className="icon-button" title={t('See it all')} aria-label={t('See it all')} onClick={seeAll}>
        <Maximize size={16} />
      </button>
      <hr />
      <button type="button" className="icon-button view-stickman" title={t('Walk: click, then click on a floor, or drag onto one; double-click to walk from here')} aria-label={t('Walk: click, then click on a floor, or drag onto one; double-click to walk from here')} {...props.stickman}>
        <PersonStanding size={16} />
      </button>
      {props.children}
    </div>
  )
}
