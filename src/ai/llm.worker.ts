/// <reference lib="webworker" />
/** Языковая модель прямо в браузере, на видеокарте (WebGPU). Вопросы никуда не отправляются: скачиваются только веса. */
import { AutoModelForCausalLM, AutoTokenizer, env, InterruptableStoppingCriteria, TextStreamer } from '@huggingface/transformers'

env.allowLocalModels = false
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string }
export type In = { type: 'load'; repo: string; rev: string } | { type: 'gen'; id: number; messages: Msg[]; max: number } | { type: 'stop' }
export type Out = { type: 'progress'; loaded: number; total: number } | { type: 'ready' } | { type: 'fail'; message: string } | { type: 'part' | 'done'; id: number; text: string } | { type: 'error'; id: number; message: string }
const post = (m: Out) => (self as unknown as Worker).postMessage(m), halt = new InterruptableStoppingCriteria()
let tok: any, model: any, chain: Promise<void> = Promise.resolve() // eslint-disable-line @typescript-eslint/no-explicit-any

async function load(repo: string, revision: string) {
  const files = new Map<string, [number, number]>(); let last = 0
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => { if (p.status !== 'progress' || !p.file) return; files.set(p.file, [p.loaded ?? 0, p.total ?? 0]); const now = Date.now(); if (now - last < 200) return; last = now; let a = 0, b = 0; for (const [x, y] of files.values()) { a += x; b += y } post({ type: 'progress', loaded: a, total: b }) }
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(o?: object): Promise<{ features: Set<string> } | null> } }).gpu, ad = await gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!ad) throw new Error('no-webgpu')
  tok = await AutoTokenizer.from_pretrained(repo, { revision, progress_callback })
  model = await AutoModelForCausalLM.from_pretrained(repo, { revision, dtype: ad.features.has('shader-f16') ? 'q4f16' : 'q4', device: 'webgpu', progress_callback })
}
async function gen(id: number, messages: Msg[], max: number) {
  halt.reset(); let text = ''
  const inp = tok.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true, enable_thinking: false })
  const streamer = new TextStreamer(tok, { skip_prompt: true, skip_special_tokens: true, callback_function: (t: string) => { text += t; post({ type: 'part', id, text }) } } as ConstructorParameters<typeof TextStreamer>[1])
  await model.generate({ ...inp, max_new_tokens: max, do_sample: false, repetition_penalty: 1.05, streamer, stopping_criteria: halt }); post({ type: 'done', id, text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim() })
}
self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data
  if (m.type === 'stop') halt.interrupt()
  else if (m.type === 'load') chain = chain.then(() => load(m.repo, m.rev)).then(() => post({ type: 'ready' }), (x) => post({ type: 'fail', message: String((x as Error)?.message ?? x) }))
  else chain = chain.then(() => gen(m.id, m.messages, m.max)).catch((x) => post({ type: 'error', id: m.id, message: String((x as Error)?.message ?? x) }))
}
