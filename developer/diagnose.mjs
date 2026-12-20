// Optional one-shot analysis. No model call is made by the dashboard or agent.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { observe, pairedSource } from './dashboard.mjs'
import { reportWithCodex } from './codex-repair.mjs'

export async function analyze(exchange, korean, ask = reportWithCodex) {
  // Reuse the read-only projection. Never interpolate IDs, logs, or free text.
  const d = await observe(exchange)
  if (d.state !== 'unavailable' && !d.last) throw Error('No incident')
  const p = d.policy
  const facts = {
    state: d.state, ticketReported: !!d.recovery, journalCategory: d.last?.kind ?? 'unknown',
    automaticRecovery: p?.phase ?? 'unknown', stopSignal: p?.reason ?? 'unknown',
    referenceReceiptMatches: d.price ? d.price === '12.50' : null,
    priceErrorInDiscounts: Number.isFinite(d.last?.delta) ? Math.round(d.last.delta*10)/10 : null
  }
  const prompt = [
    'You are reviewing a ShareS kiosk pricing incident. Reply in ' + (korean ? 'Korean' : 'English') + '.',
    'Return one short sentence per field. Give a likely cause, observed evidence, remaining uncertainty,',
    'one read-only check, an operator recovery recommendation and a stop condition.',
    'No commands or code. Never claim certainty. No restart while pending, failed, held or running.',
    'Prefer inspection if evidence is insufficient. Only a stopped worker with a ticket supports manual recovery.',
    'The journal may refer to an older build. A drill is an intentional stop. Held means a repeat stop.',
    'The price error is (actual minus expected) divided by discount, clipped to [-5,5].',
    'A positive discount should reduce the total. Only verified confirms an automatic recovery.',
    JSON.stringify(facts)
  ].join('\n')
  const result = await ask(prompt)
  const fields = ['hypothesis','evidence','uncertainty','nextCheck','recoveryPlan','stopCondition']
  if (!result || typeof result !== 'object' || Object.keys(result).length !== fields.length ||
      !fields.every(k => typeof result[k] === 'string' && result[k].trim() && result[k].length <= 600 &&
        !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(result[k]))) throw Error('Invalid report')
  return { facts, advisory:result }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args[0] !== '--pair' || !args[1] || args[1].startsWith('--') ||
      !(args.length === 2 || args.length === 3 && args[2] === '--ko')) {
    console.error('npm run diagnose -- --pair <pair-root> [--ko]\nSends categorical telemetry and a bounded pricing ratio to Codex once. Uses your account.')
    if (args[0] !== '--help') process.exitCode = 1
  } else {
    try {
      const agent = await pairedSource(args[1])
      const report = await analyze(agent.exchange,args[2] === '--ko')
      console.log(JSON.stringify(report,null,2))
    } catch {
      console.error('No report. Check connectivity, incident history and Codex CLI access. No recovery requested.')
      process.exitCode = 1
    }
  }
}
