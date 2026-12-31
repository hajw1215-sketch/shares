import { leftEdge } from './stub'
import { span } from './track'

export function solve(part: number, width: number, inset: number): number {
  return part === 1 ? leftEdge(width, inset) : span(width, inset)
}
