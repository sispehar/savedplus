import { createRoot } from 'react-dom/client'
import { Popup } from './Popup'

const container = document.getElementById('sp-popup-root')
if (container) {
  createRoot(container).render(<Popup />)
}
