import {start,end,fee,cost,insert} from './orders'
import {profit,compatible} from './policy'

const best = new StaticArray<i32>(13)
let count:i32 = 0

export function reset():void { count = 0 }
export function offer(from:i32, until:i32, paid:i32, fuel:i32):bool {
  if (count >= 12 || from < 0 || until <= from || until > 1440 ||
      paid < 0 || paid > 1000000 || fuel < 0 || fuel > 1000000) return false
  insert(count++,from,until,paid,fuel)
  return true
}

// Weighted interval scheduling. Skipping every order is legal.
export function optimize(turnaround:i32):i32 {
  if (turnaround < 0 || turnaround > 1440) return -1
  best[0] = 0
  for (let i:i32 = 0; i < count; ++i) {
    let lo:i32 = 0, hi:i32 = i
    while (lo < hi) {
      let mid = (lo + hi) >>> 1
      if (compatible(end[mid],turnaround,start[i])) lo = mid + 1
      else hi = mid
    }
    best[i + 1] = max(best[i],best[lo] + profit(fee[i],cost[i]))
  }
  return best[count]
}
