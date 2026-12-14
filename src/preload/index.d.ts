import type { RepoLensAPI } from '../shared/types'

declare global {
  interface Window {
    repoLens: RepoLensAPI
    __REPOLENS_RUNTIME__?: 'electron' | 'extension'
  }
}

export {}
