import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { installTabSessionShim } from './utils/tabSessionShim.js'
import './index.css'
import './styles/motion.css'
import App from './App.jsx'

installTabSessionShim()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

// Fade out the instant boot splash once React has painted
const splash = document.getElementById('dv-boot-splash')
if (splash) {
  requestAnimationFrame(() => {
    splash.classList.add('is-hidden')
    setTimeout(() => splash.remove(), 450)
  })
}

