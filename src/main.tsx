import { createRoot } from 'react-dom/client'
import './style.css'
import { Editor } from './canvas/Editor'
import { Toolbar } from './ui/Toolbar'

createRoot(document.getElementById('root')!).render(<><Editor /><Toolbar /></>)
