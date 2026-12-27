import type { Probe } from '../probe'

/*
 * A picture attached to a message of the Assistant is still sent to the model once its session is
 * made again (#139): after another thinking effort, after the conversation is left and reopened,
 * and after the page is reloaded. The test model ("picture" in a message) says how many it is sent.
 * Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  const setUp = () => app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: false } })))
  await setUp()
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  // A corner of the editor, as the composer's paperclip would attach a picture.
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 60, height: 60 } })
  await page.locator('.assistant-actions input[type=file]').setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: png })
  await page.waitForSelector('.assistant-attachments img, .assistant-composer img')
  const ask = async (text: string) => {
    await page.locator('.assistant-composer textarea').fill(text)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !(window as any).opencalque.assistant.chat.getState().busy && (window as any).opencalque.assistant.chat.getState().entries.at(-1)?.role === 'assistant')
    await page.waitForTimeout(200)
    return app((oc) => oc.assistant.chat.getState().entries.filter((e: { role: string }) => e.role === 'assistant').at(-1)?.text)
  }
  const first = await ask('what is in this picture?')
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, reasoningEffort: 'high' } })))
  const effort = await ask('the picture, still there?')
  const id = await app((oc) => oc.assistant.chat.getState().current)
  await app((oc) => oc.assistant.fresh())
  await app((oc, id) => oc.assistant.open(id), id)
  const reopened = await ask('and now, the picture?')
  await page.reload()
  await page.waitForFunction(() => (window as any).opencalque)
  await setUp()
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await app((oc, id) => oc.assistant.open(id), id)
  const reloaded = await ask('after a reload, the picture?')
  await shot('conversation', '.assistant-panel')
  return { first, effort, reopened, reloaded }
}
