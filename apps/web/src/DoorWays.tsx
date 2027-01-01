import { useMemo } from 'react'
import type { NodeOf, ParametricKind } from '@opencalque/core'
import { chooseWay, doorWays, type DoorWay } from './canvas/doorWays'
import { registry } from './extensions'
import { t } from './i18n'
import { ObjectPicture } from './panels/properties/objectPicture'
import { buttonOfMode, placeModeOf } from './placeModes'
import { useStore } from './store'
import { OneOf } from './ui'

const keyOf = (way: DoorWay) => `${way.hinge ?? ''}|${way.flip}`

/** What a way is called: its hinge, when it has one, and the side it opens to on a level wall. */
function called({ hinge, flip }: DoorWay): string {
  if (hinge === undefined) return flip ? t('Turned upward on a level wall') : t('Turned downward on a level wall')
  if (hinge === 'Right') return flip ? t('Hinge on the right, opens upward on a level wall') : t('Hinge on the right, opens downward on a level wall')
  return flip ? t('Hinge on the left, opens upward on a level wall') : t('Hinge on the left, opens downward on a level wall')
}

/** The door being placed and the ways it can open, by a tool that has no modes of its own in the bar, as windows have. */
export function useWaysToOpen(): { kind: ParametricKind; props: Record<string, unknown>; ways: DoorWay[] } | null {
  const placing = useStore((s) => (s.tool === 'place' && s.placing?.type === 'parametric' && !buttonOfMode(placeModeOf(s.tool, s.placing)) ? s.placing : null))
  return useMemo(() => {
    const kind = placing && registry.parametric.get(placing.kind)
    if (!kind?.opening) return null
    const props = placing?.props ?? {}
    const ways = doorWays(kind, props)
    return ways.length > 0 ? { kind, props, ways } : null
  }, [placing])
}

/** In the bar while a door is placed: which way it opens, each way as a picture of it on a level wall. */
export function DoorWays({ kind, props, ways }: { kind: ParametricKind; props: Record<string, unknown>; ways: DoorWay[] }) {
  const kept = useStore((s) => s.placingKept)
  const node = useMemo(() => ({ id: 'placing', type: 'parametric', kind: kind.kind, props, x: 0, y: 0, parent: '', order: 'a0' }) as NodeOf<'parametric'>, [kind, props])
  const now = registry.resolveProps(kind, props)
  const current = ways.find((way) => way.flip === Boolean(now.flip) && (way.hinge === undefined || way.hinge === now.hinge))
  return (
    <div className="quick-group door-ways">
      <OneOf
        label={t('Which way it opens')}
        value={kept && current ? keyOf(current) : ''}
        onChange={(key) => chooseWay(ways.find((way) => keyOf(way) === key) ?? null)}
        options={[
          { value: '', word: t('By the pointer'), title: t('Opens to the side of the wall the pointer is on') },
          ...ways.map((way) => ({ value: keyOf(way), word: <ObjectPicture node={node} view="plan" props={way} />, title: called(way) })),
        ]}
      />
    </div>
  )
}
