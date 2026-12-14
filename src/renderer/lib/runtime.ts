export function isExtensionRuntime(): boolean {
  return typeof window !== 'undefined' && window.__REPOLENS_RUNTIME__ === 'extension'
}
