import {useState} from 'react'
import {award} from './game/score'
import './court.css'

export default function App(){
  const [score, setScore] = useState(0)
  return <main className="court">
    <header>RALLY    /    COURT  01</header>
    <h1>Match point</h1>
    <p>HOME TEAM</p>
    <output>{score}</output>
    <button className="primary" onClick={() => setScore(award(score, 1))}>Goal</button>
    <button className="secondary" onClick={() => setScore(0)}>Reset</button>
    <footer>FRIENDLY   /   LIVE SCORE</footer>
  </main>
}
