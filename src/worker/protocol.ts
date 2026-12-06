/** Типы для вычислительного воркера. */
export type TaskFn = (args: any) => any

export interface SimDef<A = any, S = any> {
  /** Создать состояние симуляции */
  init(args: A): S
  /** Выполнить n итераций (мутирует состояние) */
  step(state: S, n: number): void
  /** Сколько итераций уже сделано */
  done(state: S): number
  /** Сериализуемый снимок для UI (может сбрасывать "дельты" в состоянии) */
  snapshot(state: S): any
}

export type ComputeModule = { tasks?: Record<string, TaskFn>; sims?: Record<string, SimDef> }

export type ToWorker =
  | { type: 'task'; id: number; name: string; args: any }
  | { type: 'sim:start'; id: number; name: string; args: any; total: number }
  | { type: 'sim:pause'; id: number }
  | { type: 'sim:resume'; id: number }
  | { type: 'sim:stop'; id: number }

export type FromWorker =
  | { type: 'result'; id: number; result: any; ms: number }
  | { type: 'error'; id: number; message: string }
  | { type: 'sim:progress'; id: number; snap: any; done: number; total: number; finished: boolean; rate: number }
