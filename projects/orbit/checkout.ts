import { quote } from './pricing'

export function solve(price: number, quantity: number): number {
  return quote(price, quantity)
}
