import type { Probe } from '../probe'

/*
 * Who is at work in the Assistant panel and how experts show, staged without a model: the
 * Assistant alone (a spinner and its name below its bubble), one expert answering in the thread,
 * then a second brought in, which makes them a discussion (folded while they work, done, unfolded).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: true, apply: 'approve' } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await app((oc) => {
    oc.assistant.chat.setState({ busy: true, entries: [{ role: 'user', text: 'Make me a flat of 120 m²' }] })
    oc.assistant.work.setState({ cursors: { assistant: { page: '', label: 'Thinking…', active: true } } })
  })
  await page.locator('.voice-bubble .timeline-row.live').waitFor()
  await shot('assistant at work', '[data-panel="assistant"]')
  // Its replies and the steps of its tools in one bubble, each reply followed by more a step with its dot, the last its answer, its thinking as it comes, the spinner in its head.
  await app((oc) => {
    oc.assistant.chat.setState((s) => ({
      entries: [
        ...s.entries,
        { role: 'assistant', text: 'I draw the shell and the partitions myself: 10 × 8 m inside, north at the top.' },
        { role: 'activity', text: 'Looked at the drawing' },
        { role: 'assistant', text: 'The doors of the bedrooms open towards the living room. I turn them over.' },
        { role: 'activity', text: 'Looked at the drawing' },
        { role: 'thinking', text: 'I am checking that every room closes.\nNow I weigh where the kitchen goes: the south-east corner gets the morning sun.' },
        { role: 'assistant', text: 'I drew the flat: **78.3 m²** inside, 10.00 × 8.00 m.\n\n| Room | Area |\n|---|---|\n| Living room | 43.50 m² |\n| Bedroom 1 | 12.96 m² |' },
      ],
    }))
  })
  await page.locator('.voice-bubble .work-spinner').waitFor()
  await shot('assistant steps', '[data-panel="assistant"]')
  await app((oc) => oc.assistant.chat.setState((s) => ({ entries: s.entries.slice(0, 1) })))
  // A room of the drawing the Assistant names by its id: a chip with its name.
  await app((oc) => oc.store.apply([{ op: 'add_node', node: { id: 'n_vkpzxsouo7', type: 'room', parent: oc.state().page, layer: 'layer_1', x: 0, y: 0, name: 'Room 01' } } as never]))
  await app((oc) => {
    oc.assistant.chat.setState((s) => ({
      entries: [...s.entries, { role: 'assistant', text: 'I bring in the architect to draw the plan.' }, { role: 'consult', id: 'c1', speaker: 'architect', text: "Draw a flat of 120 m², three bedrooms, the living room to the south; furnish room n_vkpzxsouo7 ('Room 01') as a bedroom." }],
    }))
    oc.assistant.work.setState({ cursors: { architect: { page: '', label: 'adds 58 objects', active: true } } })
  })
  await page.locator('.expert-answer .work-spinner').waitFor()
  await shot('expert at work', '[data-panel="assistant"]')
  await app((oc) => {
    oc.assistant.chat.setState((s) => ({
      entries: [
        ...s.entries.map((e) => (e.id === 'c1' ? { ...e, done: true } : e)),
        { role: 'assistant', text: 'A T4 of 120 m²: the living room and kitchen open to the south, **three bedrooms** to the north, one bathroom; `n_vkpzxsouo7` is the main bedroom.', speaker: 'architect', within: 'c1' },
      ],
    }))
    oc.assistant.work.setState({ cursors: {} })
  })
  await page.locator('.expert-answer-asked').click()
  await shot('expert answered', '[data-panel="assistant"]')
  await app((oc) => {
    oc.assistant.chat.setState((s) => ({
      entries: [...s.entries, { role: 'consult', id: 'c2', speaker: 'heating', text: 'Place the radiators of the flat.' }],
    }))
    oc.assistant.work.setState({ cursors: { heating: { page: '', label: 'measures the rooms', active: true } } })
  })
  await page.locator('.discussion .work-spinner').waitFor()
  await shot('discussion at work', '[data-panel="assistant"]')
  await app((oc) => {
    oc.assistant.chat.setState((s) => ({
      busy: false,
      entries: [
        ...s.entries.map((e) => (e.id === 'c2' ? { ...e, done: true } : e)),
        { role: 'assistant', text: 'One radiator under each window, 80 cm in the bedrooms.', speaker: 'heating', within: 'c2' },
        { role: 'assistant', text: 'The plan and the radiators go together: two cards wait for you.' },
      ],
    }))
    oc.assistant.work.setState({ cursors: {} })
  })
  await shot('discussion done', '[data-panel="assistant"]')
  await page.locator('.discussion .fold-toggle').click()
  await page.waitForTimeout(300)
  await shot('discussion open', '[data-panel="assistant"]')
}
