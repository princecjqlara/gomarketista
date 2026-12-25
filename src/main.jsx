import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import Booking from './Booking'
import App from './App'
createRoot(document.getElementById('root')).render(
  location.pathname === '/book' ? <Booking /> : <App />,
)
