import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import './App.css'
import './theme.css'
import './suite.css'
import './settings.css'
import './appearance.css'
import './editorPreferences.css'
import './options.css'
import './neutral.css'

import App from './App'

export function mount(account: string) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App account={account} />
      </BrowserRouter>
    </StrictMode>,
  )
}
