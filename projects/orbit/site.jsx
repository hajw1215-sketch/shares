import './presentation.js'
import React from 'react'
import {createRoot} from 'react-dom/client'
import {Orbit} from './App.jsx'
import {solve} from './verified/checkout.ts'
createRoot(document.getElementById('demo')).render(<Orbit price={solve}/>)
