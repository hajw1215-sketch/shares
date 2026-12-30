import { title } from './event'
import { fit } from './fit'

export function solve(width: number, margin: number, preferred: number): number {
  const inner = width - 2 * margin
  const limit = Math.floor(inner / title.length)
  return fit(preferred, limit)
}
