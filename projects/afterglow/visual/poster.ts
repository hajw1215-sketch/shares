import { title } from './event'
import { available, capacity } from './layout'
import { fit } from './fit'

export function solve(test: number, a: number, b: number, preferred: number): number {
  if (test === 1) return available(a, b)
  if (test === 2) return capacity(a, b)
  if (test === 3) return fit(a, b)
  const space = available(a, b)
  const limit = capacity(space, title.length)
  return fit(preferred, limit)
}
