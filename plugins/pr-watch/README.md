# pr-watch

A Claude Code mod that keeps a pane of your open pull requests beside the chat, so you can see which are still running CI, which failed and which are green without asking a session.

- **Shows the session's own repo only.** At start it asks `gh repo view` which GitHub repo the session is in, and does nothing outside one.
- **Lists the PRs you authored there**, failing first, then running, green, and drafts last, with conflict and changes-requested flags. The `#number` opens the PR.
- **Refreshes every minute**, and straight after a `gh pr create`, `gh pr merge`, `gh pr close`, `gh pr ready` or `git push` in the session.
- **Tells you when a PR flips** from running to green or failed, with a toast and a desktop notification.
- **`/prs`** opens the pane and refreshes it now. The status line shows counts such as `PRs ✗1 ●2 ✓3`.

It uses the session's own `gh` login, so it sees what that login sees. A `gh` error shows in red at the top of the pane.

```
/plugin marketplace add warwickschroeder/repo-standards
/plugin install pr-watch@repo-standards
```
