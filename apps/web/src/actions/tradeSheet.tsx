import { useState } from 'react'
import { isConfigured, sendMessage } from '../ai/chat'
import { EXPERTS, expertsIn, type ExpertId } from '../ai/experts'
import { showPanel } from '../dock'
import { t } from '../i18n'
import { usePrefs } from '../prefs'
import { Select } from '../Select'
import { ask } from '../windows'
import { TRADE_NAMES } from './sheets'

/*
 * Prepare the plan of a trade (`assistant.tradeSheet`): asks which trade, then asks it of its expert,
 * or of the Assistant when the team is off; whoever is asked makes the sheet (`make_trade_sheet`)
 * and proposes it as a card (spec of the experts, §9.3).
 */

/** The trades a sheet can be asked of: the experts the person kept, else every trade. */
function tradesOffered(): ExpertId[] {
  const { ai } = usePrefs.getState()
  const kept = ai.team ? expertsIn({ off: ai.expertsOff }) : EXPERTS
  return kept.map((e) => e.id).filter((id) => TRADE_NAMES[id] !== undefined)
}

function TradeChoice({ trades, onChange }: { trades: ExpertId[]; onChange: (id: ExpertId) => void }) {
  const [chosen, setChosen] = useState(trades[0])
  return (
    <div className="question-choice">
      <Select
        aria-label={t('Trade')}
        value={chosen}
        options={trades.map((id) => ({ value: id, label: t(TRADE_NAMES[id]) }))}
        onChange={(next) => {
          setChosen(next as ExpertId)
          onChange(next as ExpertId)
        }}
      />
    </div>
  )
}

/** Whether a sheet can be asked for: the Assistant is set up. */
export const canAskTradeSheet = () => isConfigured()

export function askTradeSheet(): void {
  const trades = tradesOffered()
  if (trades.length === 0) return
  let trade = trades[0]
  ask({
    title: t('Prepare the plan of a trade'),
    message: t('The sheet to hand the craftsman: the plan with the objects of the trade, a legend and the quantities by room. It comes as a card to approve.'),
    action: t('Prepare'),
    tone: 'accent',
    body: <TradeChoice trades={trades} onChange={(id) => (trade = id)} />,
    run: () => {
      showPanel('assistant')
      const team = usePrefs.getState().ai.team
      void sendMessage(t('Prepare the plan to hand over for {trade}.', { trade: t(TRADE_NAMES[trade]) }), [], { selection: false }, undefined, team ? trade : 'assistant')
    },
  })
}
