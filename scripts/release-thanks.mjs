// Prints the "Thanks" part of a release's text: the people whose pull requests and issues the
// commits since the previous tag name (#n), and the issues those pull requests close, each person
// as an @mention with the numbers. Reports sent from
// the app have no author of their own and are thanked together; the owner and bots are left out.
// Prints nothing when there is nobody to thank. Reads GitHub through `gh` (GH_TOKEN in CI).
// Usage: node scripts/release-thanks.mjs v2.27.0
import { execFileSync } from 'node:child_process'

const OWNER = 'laurent512'
const FROM_APP = 'opencalque-feedback'
// A release names a few dozen issues at most: a range gone wrong (no previous tag) stops here.
const MOST = 200

const tag = process.argv[2] ?? ''
if (!tag) {
  console.error('Usage: node scripts/release-thanks.mjs <tag>')
  process.exit(1)
}
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

let range = tag
try {
  range = `${run('git', ['describe', '--tags', '--abbrev=0', `${tag}^`])}..${tag}`
} catch {
  // The first tag: every commit up to it.
}
const log = run('git', ['log', '--format=%B', range])
const numbers = [...new Set([...log.matchAll(/(?<![\w/])#(\d+)\b/g)].map((m) => Number(m[1])))].slice(0, MOST)

/** login → { pulls, issues } */
const people = new Map()
const fromApp = []
for (let i = 0; i < numbers.length && i < MOST; i++) {
  const n = numbers[i]
  let item
  try {
    item = JSON.parse(run('gh', ['api', `repos/{owner}/{repo}/issues/${n}`]))
  } catch {
    console.error(`#${n}: not found on GitHub, left out of the thanks.`)
    continue
  }
  const login = item.user?.login ?? ''
  const labels = (item.labels ?? []).map((label) => label.name)
  if (item.pull_request) {
    // The issue a pull request answers, raised by someone else or by its author, is thanked too.
    try {
      const closes = JSON.parse(run('gh', ['pr', 'view', String(n), '--json', 'closingIssuesReferences'])).closingIssuesReferences
      for (const { number } of closes ?? []) if (!numbers.includes(number)) numbers.push(number)
    } catch {
      console.error(`#${n}: the issues it closes could not be read.`)
    }
  }
  if (login.startsWith(FROM_APP) || labels.includes('from-app')) {
    fromApp.push(n)
    continue
  }
  if (!login || login.toLowerCase() === OWNER || item.user?.type === 'Bot' || login.endsWith('[bot]')) continue
  const person = people.get(login) ?? { pulls: [], issues: [] }
  ;(item.pull_request ? person.pulls : person.issues).push(n)
  people.set(login, person)
}
const byNumber = (a, b) => a - b
for (const person of people.values()) person.pulls.sort(byNumber), person.issues.sort(byNumber)
fromApp.sort(byNumber)

const list = (ns) => {
  const refs = ns.map((n) => `#${n}`)
  return refs.length < 2 ? refs.join('') : `${refs.slice(0, -1).join(', ')} and ${refs.at(-1)}`
}
const first = ({ pulls, issues }) => Math.min(...pulls, ...issues)
const lines = [...people].sort(([, a], [, b]) => first(a) - first(b)).map(([login, { pulls, issues }]) => {
  const parts = []
  if (pulls.length) parts.push(`for ${pulls.length > 1 ? 'pull requests' : 'pull request'} ${list(pulls)}`)
  if (issues.length) parts.push(`${parts.length ? 'and ' : ''}for raising ${list(issues)}`)
  return `- @${login}, ${parts.join(', ')}.`
})
if (fromApp.length) lines.push(`- Everyone who sent a report from the app (${list(fromApp)}).`)
if (lines.length) console.log(['### Thanks', '', ...lines].join('\n'))
