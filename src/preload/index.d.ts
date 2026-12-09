import type { RepoLensAPI } from '../shared/types'

declare global {
  interface Window {
    repoLens: RepoLensAPI
  }
}

export {}
