import React from 'react'
export default function Quantity({qty,setQty}){
  return <div className="picker">
    {[2,3,4,5,6].map(n=><button key={n} className="pick" onClick={()=>setQty(String(n))}>Qty {n}</button>)}
    <span>Selected {qty}</span>
  </div>
}
