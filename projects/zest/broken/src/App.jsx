import React, {useState} from 'react'
import {subtotal} from './money'
import {withFee} from './packing'
import Quantity from './Quantity'
import './shop.css'

export default function App(){
  const [page,go]=useState('Menu')
  const [qty,setQty]=useState('1')
  const [bag,setBag]=useState(0)
  const total=subtotal(8,bag)
  return <main>
    <header>ZEST  /  FRESH PRESS</header>
    <h1>{page}</h1>
    {page==='Menu' && <section>
      <div className="sun">Orange crush</div>
      <p>Quantity   /   $8 each</p>
      <Quantity qty={qty} setQty={setQty}/>
      <button onClick={()=>{setBag(Number(qty));go('Cart')}}>Add to cart</button>
    </section>}
    {page==='Cart' && <section>
      <div className="sun">Orange crush</div>
      <p>Bottles in cart</p><strong>{bag}</strong>
      <button onClick={()=>go('Review')}>Review order</button>
      <button className="back" onClick={()=>go('Menu')}>Edit quantity</button>
    </section>}
    {page==='Review' && <section>
      <div className="sun">Pickup</div>
      <p>Includes a $3 packing fee</p>
      <button onClick={()=>go('Cart')}>Back to cart</button>
    </section>}
    <footer><span>Total   /   USD</span><output>{page==='Review'?withFee(total,3):total}</output></footer>
  </main>
}
