import { describe, expect, it } from 'vitest'
import {
  buildCustomOriginPattern,
  getActionBadgeForContext,
  isSafeExternalUrl,
  pruneCacheEntries
} from '../src/extension/helpers'
import { createRepoContext, extractGitHubContextFromUrl, type CachedAnalysisEntry } from '../src/shared/types'

describe('Chrome extension helpers', () => {
  it('maps active GitHub contexts to expected toolbar badges', () => {
    expect(getActionBadgeForContext(null)).toEqual({ text: '' })

    const repoCtx = createRepoContext('facebook', 'react')
    expect(getActionBadgeForContext(repoCtx)).toEqual({
      text: 'REPO',
      backgroundColor: '#18181B',
      textColor: '#EDEDED'
    })

    const prCtx = extractGitHubContextFromUrl('https://github.com/facebook/react/pull/42')!
    expect(getActionBadgeForContext(prCtx)).toEqual({
      text: 'PR',
      backgroundColor: '#0070F3',
      textColor: '#FFFFFF'
    })

    const issueCtx = extractGitHubContextFromUrl('https://github.com/facebook/react/issues/99')!
    expect(getActionBadgeForContext(issueCtx)).toEqual({
      text: 'ISS',
      backgroundColor: '#F5A623',
      textColor: '#000000'
    })

    const fileCtx = extractGitHubContextFromUrl(
      'https://github.com/facebook/react/blob/main/package.json'
    )!
    expect(getActionBadgeForContext(fileCtx)).toEqual({
      text: 'FILE',
      backgroundColor: '#22C55E',
      textColor: '#000000'
    })
  })

  it('prunes LRU cache entries down to the max cap and evicts oldest entries first', () => {
    const cache: Record<string, CachedAnalysisEntry> = {}
    for (let i = 1; i <= 45; i++) {
      cache[`key-${i}`] = {
        kind: 'repo',
        owner: 'owner',
        repo: `repo-${i}`,
        analyzedAt: i * 1000,
        result: {
          project_name: `Repo ${i}`,
          one_liner: 'Test summary.',
          everyday_analogy: { title: 'Test', explanation: 'Test' },
          who_is_this_for: ['Developers'],
          key_capabilities: [{ title: 'Cap', plain_description: 'Desc' }],
          walkthrough_example: {
            scenario: 'Scenario',
            steps: [
              {
                step_number: 1,
                title: 'Step',
                what_happens: 'Action',
                behind_the_scenes: 'Detail',
                source_file: ''
              }
            ],
            final_result: 'Done'
          },
          jargon_translator: [{ term: 'Term', plain_english: 'Meaning' }],
          mermaid_diagram: 'flowchart TD\nA["Start"] --> B["End"]'
        }
      }
    }

    const pruned = pruneCacheEntries(cache, 40)
    const keys = Object.keys(pruned)
    expect(keys).toHaveLength(40)
    // Oldest 5 entries (key-1 .. key-5) should have been evicted
    expect(pruned['key-1']).toBeUndefined()
    expect(pruned['key-5']).toBeUndefined()
    // Newer entries (key-6 .. key-45) remain
    expect(pruned['key-6']).toBeDefined()
    expect(pruned['key-45']).toBeDefined()
  })

  it('validates external URLs safely and builds origin patterns for custom providers', () => {
    expect(isSafeExternalUrl('https://github.com/facebook/react')).toBe(true)
    expect(isSafeExternalUrl('http://localhost:11434')).toBe(true)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('file:///C:/Windows/System32')).toBe(false)
    expect(isSafeExternalUrl('not-a-url')).toBe(false)

    expect(buildCustomOriginPattern('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/*'
    )
    expect(buildCustomOriginPattern('http://localhost:11434/v1')).toBe('http://localhost:11434/*')
    expect(buildCustomOriginPattern('ftp://example.com')).toBeNull()
    expect(buildCustomOriginPattern('')).toBeNull()
  })
})
