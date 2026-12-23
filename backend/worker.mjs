import { createInterface } from 'node:readline'
import { run } from './crdt.mjs'

// Only the Go parent can submit jobs. Keep stdout strictly newline-delimited JSON.
for await (const line of createInterface({ input: process.stdin })) {
  try {
    console.log(JSON.stringify(run(JSON.parse(line))))
  } catch {
    console.log('{}')
  }
}
