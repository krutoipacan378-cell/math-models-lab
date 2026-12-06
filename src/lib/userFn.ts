import { compile } from 'mathjs'

/** Compile a user expression in given variables into a fast JS function. Throws on syntax errors. */
export function compileFn(expr: string, vars: string[] = ['x']): (...args: number[]) => number {
  const code = compile(expr)
  return (...args: number[]) => {
    const scope: Record<string, number> = {}
    vars.forEach((v, i) => (scope[v] = args[i]))
    const r = code.evaluate(scope)
    return typeof r === 'number' ? r : Number(r)
  }
}

export function tryCompile(expr: string, vars: string[] = ['x']): { fn?: (...a: number[]) => number; error?: string } {
  try {
    const fn = compileFn(expr, vars)
    const probe = fn(...vars.map(() => 0.37))
    if (typeof probe !== 'number' || Number.isNaN(probe) && false) return { error: 'Выражение не числовое' }
    return { fn }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
