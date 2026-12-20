export type Ci = 'failing' | 'running' | 'green' | 'none'

export type Pr = {
  key: string
  repo: string
  number: number
  title: string
  url: string
  ci: Ci
  isDraft: boolean
  hasConflict: boolean
  isChangesRequested: boolean
}

export type Board = { prs: Pr[]; checkedAt: string | null; error: string | null }

declare module 'claude-code' {
  interface PluginState {
    'pr-watch': { board: Shaped<Board> }
  }
}
