// Regression fixture. The contract requires net income and inclusive handoff.
export function profit(fee:i32, cost:i32):i32 {
  return fee + cost
}

export function compatible(end:i32, turnaround:i32, start:i32):bool {
  return end + turnaround < start
}
