import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, Ci, Pr } from '../types'

const PANE = 'pr-watch'
const POLL_MS = 60_000
// Any of these changes a PR or restarts its checks, so the pane refreshes after one.
const PR_COMMAND = /\bgh\s+pr\s+(create|merge|close|ready)\b|\bgit\s+push\b/

const query = (repo: string) => `query {
  search(query: "is:pr is:open author:@me repo:${repo}", type: ISSUE, first: 50) {
    nodes { ... on PullRequest {
      number title url isDraft mergeable reviewDecision
      repository { nameWithOwner }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    } }
  }
}`

const board = atom({ plugin: 'pr-watch', key: 'board' } as const, { prs: [], checkedAt: null, error: null } as Board, {
  shape: 'board-1',
})

const ORDER: Ci[] = ['failing', 'running', 'green', 'none']
const MARK: Record<Ci, string> = { failing: '✗', running: '●', green: '✓', none: '·' }
const COLOR = { failing: 'error', running: 'warning', green: 'success', none: 'inactive' } as const

function toCi(rollup: string | undefined): Ci {
  if (rollup === 'SUCCESS') return 'green'
  if (rollup === 'FAILURE' || rollup === 'ERROR') return 'failing'
  if (rollup === 'PENDING' || rollup === 'EXPECTED') return 'running'
  return 'none'
}

type Node = {
  number: number
  title: string
  url: string
  isDraft: boolean
  mergeable: string
  reviewDecision: string | null
  repository: { nameWithOwner: string }
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

function toPr(n: Node): Pr {
  return {
    key: `${n.repository.nameWithOwner}#${n.number}`,
    repo: n.repository.nameWithOwner,
    number: n.number,
    title: n.title,
    url: n.url,
    ci: toCi(n.commits.nodes[0]?.commit.statusCheckRollup?.state),
    isDraft: n.isDraft,
    hasConflict: n.mergeable === 'CONFLICTING',
    isChangesRequested: n.reviewDecision === 'CHANGES_REQUESTED',
  }
}

function summary(prs: Pr[]): string | undefined {
  if (prs.length === 0) return undefined
  const counts = ORDER.filter(ci => ci !== 'none')
    .map(ci => [ci, prs.filter(pr => pr.ci === ci).length] as const)
    .filter(([, count]) => count > 0)
    .map(([ci, count]) => `${MARK[ci]}${count}`)

  return `PRs ${counts.join(' ') || prs.length}`
}

async function findRepo($: EngineInterface): Promise<string | undefined> {
  const ran = await $.process.run(['gh', 'repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'])

  return ran.exitCode === 0 ? ran.stdout.trim() : undefined
}

async function refresh($: EngineInterface, repo: string) {
  const ran = await $.process.run(['gh', 'api', 'graphql', '-f', `query=${query(repo)}`], { timeoutMs: 30_000 })
  const checkedAt = new Date().toISOString()
  if (ran.exitCode !== 0) {
    const error = `gh exited ${ran.exitCode}: ${ran.stderr.trim().split('\n')[0]}`
    await update($, board, old => ({ ...old, checkedAt, error }))
    $.ui.status(`PRs: ${error.slice(0, 60)}`)
    return
  }

  const prs = (JSON.parse(ran.stdout).data.search.nodes as Node[]).map(toPr)
  const before = await read($, board)
  await update($, board, () => ({ prs, checkedAt, error: null }))
  $.ui.status(summary(prs))

  const was = new Map(before.prs.map(pr => [pr.key, pr.ci]))
  for (const pr of prs) {
    const old = was.get(pr.key)
    if (old === undefined || old === pr.ci || (pr.ci !== 'green' && pr.ci !== 'failing')) continue
    const text = `${pr.key} ${pr.ci === 'green' ? 'is green' : 'failed CI'}: ${pr.title}`
    $.ui.toast(text, { timeoutMs: 10_000 })
    await $.ui.notify(text, { title: 'PR checks' })
  }
}

export const register: Register = on => {
  // The GitHub repo the session works in; unset outside one, where the mod does nothing.
  let repo: string | undefined

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    repo = await findRepo($)
    if (repo === undefined) return started
    const here = repo
    await $.command.register({ name: 'prs', description: `Open the PR checks pane for ${here} and refresh it now` })
    void $.ui.open({ id: PANE, title: `PRs · ${here}` })
    $.clock.every(POLL_MS, () => refresh($, here))
    void refresh($, here)

    return started
  })

  on('command.run', { command: 'prs' }, async $ => {
    if (repo === undefined) return { text: 'This session is not in a GitHub repo.' }
    await $.ui.open({ id: PANE, title: `PRs · ${repo}` })
    await refresh($, repo)

    return { text: 'PR checks refreshed.' }
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (repo !== undefined && PR_COMMAND.test(e.command)) {
      const here = repo
      void refresh($, here)
      // GitHub's search lists a new PR a few seconds after it is made.
      $.clock.after(15_000, () => refresh($, here))
    }

    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link } = $.ui.resolve(e)
    const { prs, checkedAt, error } = await read($, board)
    const sorted = [...prs].sort(
      (a, b) => Number(a.isDraft) - Number(b.isDraft) || ORDER.indexOf(a.ci) - ORDER.indexOf(b.ci),
    )
    const titleRoom = Math.max(10, (e.viewport?.columns ?? 60) - 6)

    return (
      <Box flexDirection="column">
        {error !== null && <Text color="error">{error}</Text>}
        {checkedAt === null && <Text dimColor>Checking GitHub…</Text>}
        {checkedAt !== null && sorted.length === 0 && <Text dimColor>No open PRs.</Text>}
        {sorted.map(pr => (
          <Box flexDirection="column">
            <Text>
              <Text color={COLOR[pr.ci]}>{MARK[pr.ci]} </Text>
              <Link href={pr.url} label={`#${pr.number}`} />
              {pr.isDraft && <Text dimColor> draft</Text>}
              {pr.hasConflict && <Text color="error"> conflict</Text>}
              {pr.isChangesRequested && <Text color="warning"> changes asked</Text>}
            </Text>
            <Text dimColor>  {pr.title.length > titleRoom ? `${pr.title.slice(0, titleRoom - 1)}…` : pr.title}</Text>
          </Box>
        ))}
        {checkedAt !== null && <Text dimColor>Checked {checkedAt.slice(11, 16)} UTC, every minute</Text>}
      </Box>
    )
  })
}
