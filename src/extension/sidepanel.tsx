import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from '../renderer/App'
import '../renderer/styles/globals.css'
import { installExtensionBridge } from './bridge'

installExtensionBridge()
document.documentElement.classList.add('repolens-extension')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
