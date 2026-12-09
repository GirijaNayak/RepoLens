import type { RepoPlainAPI } from '../shared/types'

declare global {
  interface Window {
    repoPlain: RepoPlainAPI
  }
}

export {}
