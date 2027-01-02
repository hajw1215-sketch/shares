import React from 'react'
export default function Quantity({qty,setQty}){
  return <input type="number" aria-label="Quantity" value={qty} onChange={e=>setQty(e.target.value)}/>
}
