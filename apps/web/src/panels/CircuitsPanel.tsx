import { useState } from 'react'
import { ChevronDown, Plus, ShieldPlus, Trash2, TriangleAlert } from 'lucide-react'
import { CIRCUIT_USES, NFC_15_100, panelOf, RCD_TYPES, type CircuitSummary, type CircuitUse, type RcdSummary } from '@opencalque/core'
import { registry } from '../extensions'
import { t, tn } from '../i18n'
import { addCircuit, addRcd, changeNetwork, circuitColor, circuitTitle, problemWords, rcdTitle, removeNetwork, showObjects, USE_NAMES } from '../actions/circuits'
import { useSettledDoc, useStore } from '../store'
import { PanelActions } from '../panelHead'
import { Select } from '../Select'
import { Field, IconButton } from '../ui'

/*
 * The consumer unit of the drawing: its RCDs, each with the circuits under it, and the circuits
 * under none, each with its points and its power, marked in amber where NF C 15-100 finds something
 * wrong (`panelOf`). A click on a circuit selects what is on it and opens its settings under it.
 * While the panel is open the plan shows each object in the colour of its circuit (`circuitMarks`).
 */

/** The cross-sections of cable offered, in mm². */
const CABLES = Object.keys(NFC_15_100.cableMax).map(Number)

export function CircuitsPanel() {
  const doc = useSettledDoc()
  const panel = panelOf(doc, registry)
  const [open, setOpen] = useState<string | null>(null)
  const toggle = (id: string) => setOpen((was) => (was === id ? null : id))
  const loose = panel.circuits.filter((c) => !c.rcd)
  const add = () => setOpen(addCircuit())
  return (
    <section className="section untitled circuits-panel">
      <PanelActions>
        <IconButton title={t('Add a circuit')} onClick={add}>
          <Plus size={14} />
        </IconButton>
        <IconButton title={t('Add an RCD: the circuits under none go under it')} onClick={() => setOpen(addRcd())}>
          <ShieldPlus size={14} />
        </IconButton>
      </PanelActions>
      {panel.circuits.length === 0 && panel.rcds.length === 0 ? (
        <p className="hint">{t('No circuits yet. Add one with +, or choose a circuit for a socket or a light in Properties.')}</p>
      ) : (
        <p className="hint">
          {tn(panel.circuits.length, 'One circuit', '{n} circuits')} · {t('{power} W in all', { power: panel.power })}
        </p>
      )}
      {panel.unassigned.length > 0 && (
        <div className="problem-row circuit-loose">
          <button className="problem-go" onClick={() => showObjects(panel.unassigned.map((d) => d.id))}>
            <TriangleAlert size={13} />
            <span>{tn(panel.unassigned.length, 'One object is on no circuit: select it', '{n} objects are on no circuit: select them')}</span>
          </button>
        </div>
      )}
      {panel.rcds.map((rcd) => (
        <div key={rcd.id} className="circuit-group">
          <RcdRow rcd={rcd} open={open === rcd.id} toggle={() => toggle(rcd.id)} />
          {open === rcd.id && <RcdSettings rcd={rcd} />}
          {panel.circuits
            .filter((c) => c.rcd === rcd.id)
            .map((circuit) => (
              <CircuitBlock key={circuit.id} circuit={circuit} open={open === circuit.id} toggle={() => toggle(circuit.id)} />
            ))}
        </div>
      ))}
      {loose.length > 0 && (
        <div className="circuit-group">
          {panel.rcds.length > 0 && <div className="circuits-place">{t('Under no RCD')}</div>}
          {loose.map((circuit) => (
            <CircuitBlock key={circuit.id} circuit={circuit} open={open === circuit.id} toggle={() => toggle(circuit.id)} />
          ))}
        </div>
      )}
      {panel.circuits.length > 0 && <p className="hint">{t('Checked against {rules} (2024) as an aid: the installer’s own study decides.', { rules: panel.rules })}</p>}
    </section>
  )
}

/** An RCD's row: its number, rating, sensitivity and type, marked when it holds too many circuits. */
function RcdRow({ rcd, open, toggle }: { rcd: RcdSummary; open: boolean; toggle: () => void }) {
  const network = useStore((s) => s.doc.networks?.[rcd.id])
  const said = rcd.problems.map(problemWords).join('\n')
  return (
    <button type="button" className="material-group-head circuit-rcd" aria-expanded={open} onClick={toggle} title={said || undefined}>
      <ChevronDown size={10} className="icon-bold" />
      <span>{rcdTitle(rcd.number, network ?? {})}</span>
      <span className="faint">
        {rcd.rating} A · {rcd.sensitivity} mA · {t('type {type}', { type: rcd.type })}
      </span>
      {said && <TriangleAlert size={12} className="circuit-warn" />}
    </button>
  )
}

/** A circuit's row, and its settings under it when open. */
function CircuitBlock({ circuit, open, toggle }: { circuit: CircuitSummary; open: boolean; toggle: () => void }) {
  const network = useStore((s) => s.doc.networks?.[circuit.id])
  const said = circuit.problems.map(problemWords)
  return (
    <>
      <button
        type="button"
        className={`circuit-row${open ? ' open' : ''}`}
        title={said.join('\n') || undefined}
        onClick={() => {
          if (circuit.objects.length > 0) showObjects(circuit.objects.map((d) => d.id))
          toggle()
        }}
      >
        <i className="circuit-dot" style={{ background: circuitColor(circuit.number) }} />
        <span className="circuit-name">{circuitTitle(circuit.number, network ?? { use: circuit.use })}</span>
        {circuit.points !== null && <span className="faint">{circuit.max === null ? circuit.points : `${circuit.points}/${circuit.max}`}</span>}
        <span className="faint">{circuit.rating} A</span>
        {said.length > 0 && <TriangleAlert size={12} className="circuit-warn" />}
      </button>
      {open && network && <CircuitSettings circuit={circuit} said={said} />}
    </>
  )
}

/** What a circuit is set to: its name, use, breaker, cable, RCD and power, what is wrong with it, and Delete. */
function CircuitSettings({ circuit, said }: { circuit: CircuitSummary; said: string[] }) {
  const network = useStore((s) => s.doc.networks?.[circuit.id])
  const rcds = useStore((s) => Object.values(s.doc.networks ?? {}).filter((n) => n.domain === 'electrical' && n.kind === 'rcd'))
  if (!network) return null
  const rule = NFC_15_100.uses[circuit.use]
  return (
    <div className="circuit-settings">
      <Field label={t('Name')} value={network.name ?? ''} placeholder={t(USE_NAMES[circuit.use])} onCommit={(name: string) => changeNetwork(circuit.id, { name: name.trim() || undefined })} />
      <div className="field">
        <span>{t('Use')}</span>
        <Select value={circuit.use} onChange={(use) => changeNetwork(circuit.id, { use })} options={CIRCUIT_USES.map((use: CircuitUse) => ({ value: use, label: t(USE_NAMES[use]) }))} />
      </div>
      <Field label={t('Breaker')} value={network.rating ?? ''} numeric optional suffix="A" placeholder={String(rule.rating)} onCommit={(rating: number | undefined) => changeNetwork(circuit.id, { rating: rating !== undefined && rating > 0 ? rating : undefined })} />
      <div className="field">
        <span>{t('Cable')}</span>
        <Select
          value={network.cable === undefined ? '' : String(network.cable)}
          onChange={(cable) => changeNetwork(circuit.id, { cable: cable ? Number(cable) : undefined })}
          options={[{ value: '', label: t('{cable} mm² (usual)', { cable: String(rule.cable) }) }, ...CABLES.map((cable) => ({ value: String(cable), label: `${cable} mm²` }))]}
        />
      </div>
      <div className="field">
        <span>{t('Protected by')}</span>
        <Select value={network.parent ?? ''} onChange={(parent) => changeNetwork(circuit.id, { parent: parent || undefined })} options={[{ value: '', label: t('None') }, ...rcds.map((rcd, i) => ({ value: rcd.id, label: rcdTitle(i + 1, rcd) }))]} />
      </div>
      <Field
        label={t('Power')}
        value={network.power ?? ''}
        numeric
        optional
        decimals={0}
        suffix="W"
        placeholder={t('{power} estimated', { power: circuit.power })}
        onCommit={(power: number | undefined) => changeNetwork(circuit.id, { power: power !== undefined && power >= 0 ? Math.round(power) : undefined })}
      />
      <p className="hint">
        {circuit.points !== null ? t('{points} points of {max} at most', { points: circuit.points, max: circuit.max ?? '—' }) : tn(circuit.objects.length, 'One object on it', '{n} objects on it')}
      </p>
      {said.map((text) => (
        <p key={text} className="hint circuit-said">
          <TriangleAlert size={12} className="circuit-warn" /> {text}
        </p>
      ))}
      <div className="drill-actions">
        <button className="text-button drill-action" onClick={() => removeNetwork(circuit.id)}>
          <Trash2 size={13} /> {t('Delete')}
        </button>
      </div>
    </div>
  )
}

/** What an RCD is set to: its name, rating, type and sensitivity, and Delete, which leaves its circuits under none. */
function RcdSettings({ rcd }: { rcd: RcdSummary }) {
  const network = useStore((s) => s.doc.networks?.[rcd.id])
  if (!network) return null
  return (
    <div className="circuit-settings">
      <Field label={t('Name')} value={network.name ?? ''} onCommit={(name: string) => changeNetwork(rcd.id, { name: name.trim() || undefined })} />
      <div className="field">
        <span>{t('Rating')}</span>
        <Select value={String(rcd.rating)} onChange={(rating) => changeNetwork(rcd.id, { rating: Number(rating) })} options={[25, 40, 63].map((a) => ({ value: String(a), label: `${a} A` }))} />
      </div>
      <div className="field">
        <span>{t('Type')}</span>
        <Select value={rcd.type} onChange={(type) => changeNetwork(rcd.id, { type })} options={RCD_TYPES.map((type) => ({ value: type, label: type }))} />
      </div>
      <div className="field">
        <span>{t('Sensitivity')}</span>
        <Select value={String(rcd.sensitivity)} onChange={(sensitivity) => changeNetwork(rcd.id, { sensitivity: Number(sensitivity) })} options={[30, 300].map((mA) => ({ value: String(mA), label: `${mA} mA` }))} />
      </div>
      <p className="hint">{tn(rcd.circuits.length, 'One circuit under it', '{n} circuits under it')}</p>
      <div className="drill-actions">
        <button className="text-button drill-action" onClick={() => removeNetwork(rcd.id)}>
          <Trash2 size={13} /> {t('Delete')}
        </button>
      </div>
    </div>
  )
}
