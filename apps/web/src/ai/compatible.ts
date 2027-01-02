import { t } from '../i18n'
import { PICTURE_GONE, pictureRef, refKey, shorten, type PictureLookup, type Provider, type ToolCall, type TurnInput, type TurnStream, type Usage } from './types'

/** The tokens a service says an answer took, in the protocol's words, or undefined when it does not say. */
function usageOf(value: unknown): Usage | undefined {
  const used = value as { prompt_tokens?: unknown; completion_tokens?: unknown; prompt_tokens_details?: { cached_tokens?: unknown } } | null | undefined
  if (!used || typeof used.prompt_tokens !== 'number' || typeof used.completion_tokens !== 'number') return undefined
  const cached = used.prompt_tokens_details?.cached_tokens
  return { input: used.prompt_tokens, output: used.completion_tokens, ...(typeof cached === 'number' ? { cacheRead: cached } : {}) }
}

/**
 * Makes an HTTP request and returns the status and the body as text. Supplied by the caller so the
 * desktop app can route it. With `onChunk`, the body of a successful answer is also handed over
 * piece by piece as it arrives, and still returned whole at the end; one that cannot do this need
 * only return the body.
 */
export type Http = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
  signal: AbortSignal,
  onChunk?: (text: string) => void,
) => Promise<{ status: number; body: string }>

/** What a service said went wrong partway through an answer it had begun, or an answer that held nothing. */
export class ServiceError extends Error {}

/** A service's answer that was not a success, with its status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const OPEN = '<think>'
const CLOSE = '</think>'
/** Where a model's reasoning comes, in the services that send it apart from the reply. */
const REASONING = ['reasoning_content', 'reasoning'] as const

/**
 * One reply of the model, put together from what the service sends: the whole message at once, or
 * the deltas of a streamed answer. Reasoning comes in a field of its own (`reasoning_content` from
 * DeepSeek, Qwen and vLLM, `reasoning` from OpenRouter and Ollama) or, from some local runners, as
 * a <think> block at the start of the content; either way it is reported as thinking, and the
 * person sees only the rest as the reply.
 */
export class Reply {
  /** The content as the service sent it, <think> block included, which goes back to it unchanged. */
  content = ''
  reasoning = ''
  /** The field the reasoning came in, to give it back under the same name. */
  reasoningKey?: string
  calls: { id: string; name: string; arguments: string }[] = []
  finish?: string
  private think: 'start' | 'in' | 'out' = 'start'
  private held = ''
  /** Whether any of the reply has been shown, so that the blank lines after a <think> block are not. */
  private shown = false

  constructor(private out: TurnStream) {}

  /** Adds one delta of a streamed answer, or a whole message. */
  add(delta: any): void {
    if (!delta || typeof delta !== 'object') return
    for (const key of REASONING) {
      if (typeof delta[key] === 'string' && delta[key]) {
        this.reasoningKey ??= key
        if (key !== this.reasoningKey) continue
        this.reasoning += delta[key]
        this.out.thinking?.(delta[key])
      }
    }
    if (typeof delta.content === 'string' && delta.content) {
      this.content += delta.content
      this.route(delta.content)
    }
    if (Array.isArray(delta.tool_calls)) {
      delta.tool_calls.forEach((call: any, position: number) => {
        // A whole message lists its calls without an index; a stream gives each piece one.
        const known = call?.id ? this.calls.findIndex((c) => c?.id === call.id) : -1
        const at = typeof call?.index === 'number' ? call.index : known >= 0 ? known : this.calls.length + position
        // Capped: the index comes from the service.
        if (at < 0 || at >= 128) return
        const slot = (this.calls[at] ??= { id: '', name: '', arguments: '' })
        if (typeof call.id === 'string' && call.id) slot.id = call.id
        if (typeof call.function?.name === 'string') slot.name += call.function.name
        const args = call.function?.arguments
        if (typeof args === 'string') slot.arguments += args
        else if (args && typeof args === 'object') slot.arguments += JSON.stringify(args)
      })
    }
  }

  /** Reports what was held back while it could still turn out to be part of a tag. */
  end(): void {
    if (this.think === 'in') this.report('thinking', this.held)
    else this.show(this.held)
    this.held = ''
    this.think = 'out'
  }

  /** The calls the model asked for, those with no name left out. */
  toolCalls() {
    return this.calls.filter((call) => call && call.name).map((call, i) => ({ ...call, id: call.id || `call_${i + 1}` }))
  }

  private route(delta: string): void {
    if (this.think === 'out') return this.show(delta)
    this.held += delta
    if (this.think === 'start') {
      const lead = this.held.trimStart()
      if (lead.startsWith(OPEN)) {
        this.think = 'in'
        this.held = lead.slice(OPEN.length)
      } else if (OPEN.startsWith(lead)) {
        return
      } else {
        this.think = 'out'
        const held = this.held
        this.held = ''
        return this.show(held)
      }
    }
    const close = this.held.indexOf(CLOSE)
    if (close >= 0) {
      this.report('thinking', this.held.slice(0, close))
      const rest = this.held.slice(close + CLOSE.length)
      this.held = ''
      this.think = 'out'
      return this.show(rest)
    }
    // The end of what came may be the start of </think>: kept until the next piece says.
    let keep = Math.min(CLOSE.length - 1, this.held.length)
    while (keep > 0 && !CLOSE.startsWith(this.held.slice(-keep))) keep--
    this.report('thinking', this.held.slice(0, this.held.length - keep))
    this.held = this.held.slice(this.held.length - keep)
  }

  private show(text: string): void {
    const shown = this.shown ? text : text.trimStart()
    if (!shown) return
    this.shown = true
    this.out.text(shown)
  }

  private report(kind: 'thinking', text: string): void {
    if (text) this.out[kind]?.(text)
  }
}

/**
 * Reads a streamed answer (server-sent events, one JSON delta per `data:` line) as it arrives, or
 * a whole answer in one JSON body from a service that does not stream.
 */
export class AnswerReader {
  private mode: 'unknown' | 'events' | 'json' = 'unknown'
  private buffer = ''
  private body = ''
  /** The tokens the answer took, when the service says. */
  usage: Usage | undefined

  constructor(readonly reply: Reply) {}

  /** Whether any of the answer has come. */
  get started(): boolean {
    return this.body !== ''
  }

  push(text: string): void {
    this.body += text
    if (this.mode === 'unknown') {
      const first = this.body.trimStart()[0]
      if (first === undefined) return
      this.mode = first === '{' ? 'json' : 'events'
      text = this.body
    }
    if (this.mode === 'json') return
    this.buffer += text
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() ?? ''
    for (const line of lines) this.line(line)
  }

  /** Reads what is left, and returns the whole message the service sent when it was one JSON body. */
  finish(): Record<string, unknown> | undefined {
    let message: Record<string, unknown> | undefined
    if (this.mode === 'json') {
      const choice = JSON.parse(this.body).choices?.[0]
      message = choice?.message
      if (!message) throw new ServiceError(t('The service returned no message.'))
      this.reply.add(message)
      this.reply.finish = choice.finish_reason ?? undefined
      this.usage = usageOf(JSON.parse(this.body).usage) ?? this.usage
    } else {
      this.line(this.buffer)
      this.buffer = ''
    }
    this.reply.end()
    return message
  }

  private line(line: string): void {
    const data = line.trim()
    if (!data.startsWith('data:')) return
    const payload = data.slice(5).trim()
    if (payload === '' || payload === '[DONE]') return
    const event = JSON.parse(payload)
    if (event.error) {
      const reason = typeof event.error === 'string' ? event.error : String(event.error.message ?? JSON.stringify(event.error))
      throw new ServiceError(t('The service returned an error: {reason}', { reason: reason.slice(0, 400) }))
    }
    // Some services end with the tokens the answer took, in a piece of its own or the last one.
    this.usage = usageOf(event.usage) ?? this.usage
    const choice = event.choices?.[0]
    if (!choice) return
    this.reply.add(choice.delta ?? choice.message)
    if (choice.finish_reason) this.reply.finish = choice.finish_reason
  }
}

/**
 * Models other than Claude, through the chat-completions protocol that OpenAI introduced and most
 * other services and local runners (Ollama, LM Studio, OpenRouter, Mistral…) also accept.
 */
export function compatibleProvider(config: { apiKey: string; model: string; baseUrl: string; reasoningEffort?: string }, http: Http): Provider {
  const url = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`

  type Message = Record<string, unknown>
  /** What `snapshot` returns and `createSession` takes back: everything but the instructions. */
  interface History {
    messages: Message[]
    unanswered: string[]
  }
  const imagePart = (picture: { mime: string; data: string }) => ({ type: 'image_url', image_url: { url: `data:${picture.mime};base64,${picture.data}` } })
  const DATA = /^data:([^;,]+);base64,/
  /**
   * A copy of the conversation small enough to store: no old copies of the drawing, and each
   * picture named by its key (`restore` puts back those the app kept).
   */
  const compact = (messages: Message[]): Message[] =>
    messages.map((full) => {
      // The model's reasoning is long, and no service needs it back in a later request.
      const message = { ...full }
      for (const key of REASONING) delete message[key]
      const { content } = message
      if (typeof content === 'string') return { ...message, content: shorten(content) }
      if (!Array.isArray(content)) return message
      return {
        ...message,
        content: content.map((part) => {
          if (part.type === 'text') return { ...part, text: shorten(part.text) }
          const url: string = typeof part.image_url?.url === 'string' ? part.image_url.url : ''
          if (refKey(url)) return part
          const data = DATA.exec(url)
          return data ? { type: 'image_url', image_url: { url: pictureRef({ mime: data[1], data: url.slice(data[0].length) }) } } : { type: 'text', text: PICTURE_GONE }
        }),
      }
    })
  /** A stored conversation with its pictures back, or a note where one is no longer kept. */
  const restore = (messages: Message[], pictures: PictureLookup | undefined): Message[] =>
    messages.map((message) => {
      if (!Array.isArray(message.content)) return message
      const content = message.content.map((part) => {
        const url: unknown = part?.image_url?.url
        const key = typeof url === 'string' ? refKey(url) : null
        if (key === null) return part
        const picture = pictures?.(key)
        return picture ? imagePart(picture) : { type: 'text', text: PICTURE_GONE }
      })
      return { ...message, content }
    })

  return {
    pictures: true,
    createSession({ system, tools, history, pictures }) {
      const earlier = history as History | undefined
      let messages: Message[] = [{ role: 'system', content: system }, ...restore(earlier?.messages ?? [], pictures)]
      let unanswered: string[] = earlier?.unanswered ?? []

      return {
        async send(input: TurnInput, out, signal) {
          const added: Record<string, unknown>[] = []
          if ('results' in input) {
            for (const r of input.results) added.push({ role: 'tool', tool_call_id: r.id, content: r.content })
            // This protocol has no pictures in tool results, so they follow as a user message.
            for (const r of input.results) {
              if (!r.image) continue
              added.push({ role: 'user', content: [{ type: 'text', text: 'The picture requested above:' }, imagePart(r.image)] })
            }
          } else {
            for (const id of unanswered) added.push({ role: 'tool', tool_call_id: id, content: 'Interrupted before it ran.' })
            added.push({ role: 'user', content: input.images?.length ? [{ type: 'text', text: input.text }, ...input.images.map(imagePart)] : input.text })
          }
          const next = [...messages, ...added]

          const headers: Record<string, string> = { 'content-type': 'application/json' }
          if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`
          const body = JSON.stringify({
            model: config.model,
            messages: next,
            tools: tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } })),
            // Streamed, so that the reply and the model's reasoning show as they are written.
            stream: true,
            // Asked for only when the person chose one: 'default' leaves the service to decide.
            ...(config.reasoningEffort && config.reasoningEffort !== 'default' ? { reasoning_effort: config.reasoningEffort } : {}),
          })
          const reader = new AnswerReader(new Reply(out))
          const response = await http(url, { method: 'POST', headers, body }, signal, (chunk) => {
            if (!signal.aborted) reader.push(chunk)
          })
          if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
          if (response.status < 200 || response.status >= 300) throw new HttpError(response.status, response.body.slice(0, 400))
          // An answer that did not come in pieces is read whole.
          if (!reader.started) reader.push(response.body)
          const whole = reader.finish()
          const { reply } = reader

          const listed = reply.toolCalls()
          const calls: ToolCall[] = listed.map((call) => {
            let parsed: unknown
            try {
              parsed = JSON.parse(call.arguments)
            } catch {
              // Left unparsed on purpose: the tool rejects it and the model is told to try again.
              parsed = call.arguments
            }
            return { id: call.id, name: call.name, input: parsed }
          })
          // The reply goes back as the service sent it; one that was streamed, as it would have sent it whole.
          const message: Message = whole ?? {
            role: 'assistant',
            content: reply.content,
            ...(reply.reasoningKey ? { [reply.reasoningKey]: reply.reasoning } : {}),
            ...(listed.length > 0 ? { tool_calls: listed.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })) } : {}),
          }
          const usage = reader.usage
          // Running out of output is a truncation whether a call was cut off or the model only
          // thought: a reply whose content is empty and whose reasoning filled the budget has done
          // nothing, and must not look like a finished turn.
          if (reply.finish === 'length') {
            // Without a call cut off, what was asked is kept, and the words of a reply cut off, so
            // that the model still knows them at the next message; a step that only thought leaves no reply.
            if (listed.length === 0) {
              messages = reply.content.trim() !== '' ? [...next, message] : next
              unanswered = []
            }
            return { calls: [], stop: 'truncated', usage, ...(reply.content.trim() === '' && reply.reasoning.trim() !== '' ? { truncatedByThinking: true } : {}) }
          }
          if (reply.finish === 'content_filter') return { calls: [], stop: 'refused', usage }

          messages = [...next, message]
          unanswered = calls.map((call) => call.id)
          return { calls, stop: calls.length > 0 ? 'tools' : 'done', usage }
        },
        snapshot: (): History => ({ messages: compact(messages.slice(1)), unanswered }),
      }
    },

    describeError(error) {
      if (error instanceof DOMException && error.name === 'AbortError') return ''
      if (error instanceof ServiceError) return error.message
      if (error instanceof HttpError) {
        if (error.status === 401 || error.status === 403) return t('The API key was rejected. Check it in Preferences.')
        if (error.status === 404) return t('The service did not recognise the model “{model}” or the address {url}.', { model: config.model, url })
        if (error.status === 429) return t('Rate limit reached. Wait a moment and try again.')
        return t('The service returned an error ({status}): {reason}', { status: String(error.status), reason: error.message })
      }
      // A request that never got an answer: the address is wrong, or nothing is listening there.
      if (!(error instanceof HttpError) && !(error instanceof SyntaxError)) return t('Could not reach {url}. Check the address and that the service is running.', { url })
      return error instanceof Error ? error.message : String(error)
    },
  }
}
