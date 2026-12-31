import React, {useState} from 'react'
import './film.css'

export default function Exposure(){
  const [seconds,setSeconds] = useState<number>(5)
  return <article>
    <header>LUMEN   /   PRINT LAB</header>
    <h1>Exposure timer</h1>
    <p>SECONDS</p>
    <output>{seconds}</output>
    <button onClick={() => setSeconds(seconds * 2)}>Double</button>
    <button className="clear" onClick={() => setSeconds(5)}>Restore</button>
  </article>
}
