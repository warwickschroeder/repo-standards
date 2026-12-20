import { expect, test } from 'claude-code/testing'

const pr = (state: string) =>
  JSON.stringify({
    data: {
      search: {
        nodes: [
          {
            number: 7,
            title: 'Add pr-watch',
            url: 'https://github.com/o/r/pull/7',
            isDraft: false,
            mergeable: 'MERGEABLE',
            reviewDecision: null,
            repository: { nameWithOwner: 'o/r' },
            commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
          },
        ],
      },
    },
  })

test('a PR is announced once, when its checks go from running to green', async ($, on) => {
  let rollup = 'PENDING'
  const notified: string[] = []
  on('process.run', (_, e) => ({
    value: { exitCode: 0, isStdoutTruncated: false, isStderrTruncated: false, stderr: '', stdout: e.argv[1] === 'repo' ? 'o/r\n' : pr(rollup) },
  }))
  on('command.register', () => ({ value: { command: 'prs' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    notified.push(e.text)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prs', args: '' } as never)
  await $.command.run({ command: 'prs', args: '' } as never)
  expect(notified).toEqual([])

  rollup = 'SUCCESS'
  await $.command.run({ command: 'prs', args: '' } as never)
  await $.command.run({ command: 'prs', args: '' } as never)
  expect(notified).toEqual(['o/r#7 is green: Add pr-watch'])
})
