import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/cinzel/latin-600.css'
import '@fontsource/cinzel/latin-700.css'
import '@fontsource/source-sans-3/latin-400.css'
import '@fontsource/source-sans-3/latin-600.css'
import '@fontsource/source-sans-3/latin-700.css'
import './index.css'
import './themes.css'
import './ui.css'
import App from './App.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { DiceRollProvider } from './dice/DiceRollContext.tsx'
import { ThemeProvider, applyTheme, cachedTheme } from './theme/ThemeProvider.tsx'
import { DiceModelProvider, applyDiceModel, cachedDiceModel } from './theme/DiceModelProvider.tsx'

// Applied before React mounts (#154). The account value is authoritative, but it only arrives once
// the session request resolves -- without this the page paints Default first and visibly snaps.
applyTheme(cachedTheme())
// Same first-paint trick for dice models (#162).
applyDiceModel(cachedDiceModel())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <ThemeProvider>
        <DiceModelProvider>
          <DiceRollProvider>
            <App />
          </DiceRollProvider>
        </DiceModelProvider>
      </ThemeProvider>
    </AuthProvider>
  </StrictMode>,
)
