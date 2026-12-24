// At most twelve fixed delivery windows for one vehicle. Times are in minutes.
export const start = new StaticArray<i32>(12)
export const end = new StaticArray<i32>(12)
export const fee = new StaticArray<i32>(12)
export const cost = new StaticArray<i32>(12)

export function insert(n:i32, from:i32, until:i32, paid:i32, fuel:i32):void {
  let j = n
  while (j > 0 && end[j - 1] > until) {
    start[j] = start[j - 1]
    end[j] = end[j - 1]
    fee[j] = fee[j - 1]
    cost[j] = cost[j - 1]
    j--
  }
  start[j] = from
  end[j] = until
  fee[j] = paid
  cost[j] = fuel
}
