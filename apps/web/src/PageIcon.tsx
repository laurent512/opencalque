import { useRef, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import {
  Armchair,
  Bath,
  BedDouble,
  Building2,
  Car,
  CookingPot,
  File,
  Image,
  Map as MapIcon,
  PencilRuler,
  Sofa,
  Store,
  Briefcase,
  House,
  LandPlot,
  Trees,
  Triangle,
} from 'lucide-react'
import { levelsOn, type Document, type Node } from '@opencalque/core'
import { FLOATING, useFloating } from './floating'
import { msg, t } from './i18n'
import { apply } from './store'

/*
 * The picture a page or a level is listed with in the Pages panel (`icon`): for finding it, never
 * drawn. Left out, it says what the page is: a sheet, a building (a page with levels), a floor.
 * The names are those the format lists (`icon` in schema.ts); one it does not know is shown as left out.
 */
/**
 * A level: the mark of a floor level on a section (▽ on its line, a slab under it), which the icon
 * set has not; drawn as its icons are, so that it takes their line (`svg.lucide`). Not the stacked
 * sheets of the Layers panel, which a level is not (the owner's choice).
 */
export function LevelMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg className={`lucide lucide-level-mark${className ? ` ${className}` : ''}`} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 15h18" />
      <path d="M8 8h8l-4 7z" />
      <path d="M3 20h18" />
    </svg>
  )
}

/**
 * Adding a level: the level mark with a plus over its lines, as lucide's `FilePlus` is the sheet with
 * one, so that the two buttons of the Pages panel say what each adds.
 */
export function LevelPlus({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg className={`lucide lucide-level-plus${className ? ` ${className}` : ''}`} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 15h18" />
      <path d="M4 8h8l-4 7z" />
      <path d="M3 20h18" />
      <path d="M18 3v8" />
      <path d="M14 7h8" />
    </svg>
  )
}

const ICONS: Record<string, { icon: ComponentType<{ size?: number }>; label: string }> = {
  page: { icon: File, label: msg('Sheet') },
  building: { icon: Building2, label: msg('Building') },
  house: { icon: House, label: msg('House') },
  floor: { icon: LevelMark, label: msg('Floor') },
  roof: { icon: Triangle, label: msg('Roof') },
  site: { icon: LandPlot, label: msg('Site') },
  garden: { icon: Trees, label: msg('Garden') },
  interior: { icon: Sofa, label: msg('Interior') },
  kitchen: { icon: CookingPot, label: msg('Kitchen') },
  bathroom: { icon: Bath, label: msg('Bathroom') },
  bedroom: { icon: BedDouble, label: msg('Bedroom') },
  garage: { icon: Car, label: msg('Garage') },
  office: { icon: Briefcase, label: msg('Office') },
  shop: { icon: Store, label: msg('Shop') },
  details: { icon: PencilRuler, label: msg('Details') },
  furniture: { icon: Armchair, label: msg('Furniture') },
  mood: { icon: Image, label: msg('Mood board') },
  map: { icon: MapIcon, label: msg('Map') },
}

/** The picture a page or a level shows by default: what it is. */
const defaultIcon = (doc: Document, node: Node): string => (node.type === 'level' ? 'floor' : levelsOn(doc, node.id).length > 0 ? 'building' : 'page')

/** The name of the picture `node` is listed with: its own, or the one of what it is. */
export const iconOf = (doc: Document, node: Node): string => {
  const own = (node as { icon?: string }).icon
  return own && own in ICONS ? own : defaultIcon(doc, node)
}

/** The picture of a page or a level alone, as the Pages panel shows it: where it is named elsewhere (Send to page). */
export function PageGlyph({ doc, node, size = 14 }: { doc: Document; node: Node; size?: number }) {
  const Icon = ICONS[iconOf(doc, node)].icon
  return <Icon size={size} />
}

/**
 * The picture of a page or a level in the Pages panel, a button that opens the pictures to choose
 * from: changing it is an edit of the drawing, undone as one. The one of what it is (`defaultIcon`)
 * chosen takes its own away, so that it follows what it is again: a sheet given levels becomes a building.
 */
export function PageIcon({ doc, node }: { doc: Document; node: Node }) {
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, field, menu)
  const now = iconOf(doc, node)
  const Icon = ICONS[now].icon
  const own = (node as { icon?: string }).icon
  const pick = (name: string) => {
    const icon = name === defaultIcon(doc, node) ? null : name
    if (icon !== (own ?? null)) apply([{ op: 'update_node', id: node.id, patch: { icon } }])
    close()
  }
  const label = t('Change its picture')
  return (
    <>
      <button
        ref={field}
        type="button"
        className="page-icon"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          if (!closing.current) setOpen(!open)
        }}
      >
        <Icon size={14} />
      </button>
      {open &&
        createPortal(
          <div className={`color-menu page-icon-menu ${FLOATING}`} ref={menu} style={style} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
            {Object.entries(ICONS).map(([name, { icon: One, label }]) => (
              <button key={name} type="button" className={`page-icon-option${now === name ? ' active' : ''}`} title={t(label)} aria-label={t(label)} aria-pressed={now === name} onClick={() => pick(name)}>
                <One size={16} />
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
