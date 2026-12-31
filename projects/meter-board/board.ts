import { usage } from './quota'
import { remaining } from './remaining'

export function solve(panel: number, value: number, amount: number): number {
  return panel === 1 ? usage(value, amount) : remaining(value, amount)
}
