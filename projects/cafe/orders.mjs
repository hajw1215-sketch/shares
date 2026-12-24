// One in-memory demo store per approved session. No payment or customer data.
export const menu=[
  {id:'latte',name:'Sunrise latte',price:4500,available:true},
  {id:'bread',name:'Honey toast',price:3000,available:true},
  {id:'tea',name:'Garden matcha',price:5200,available:false}
]
export function shop(){
  const orders=new Map(),stats={menus:0,placed:0,duplicates:0,lookups:0,rejected:0}
  function call(req,namespace='demo'){
    if(!req||typeof req!=='object'||Array.isArray(req))throw Error('Bad order')
    const {op,key:token,cart,coupon,total}=req
    if(op==='menu'){stats.menus++;return {menu}}
    if(typeof token!=='string'||!/^order-[0-9]{1,4}$/.test(token))throw Error('Bad key')
    const key=namespace+'-'+token
    if(op==='receipt'){
      const saved=orders.get(key)
      if(!saved)return {error:'missing'}
      stats.lookups++;return saved.receipt
    }
    if(op!=='place'||!cart||Array.isArray(cart)||typeof cart!=='object'||!Object.keys(cart).length||
       typeof coupon!=='boolean'||!Number.isSafeInteger(total))throw Error('Bad order')
    let sum=0
    for(const [id,qty] of Object.entries(cart)){
      const entry=menu.find(item=>item.id===id&&item.available)
      if(!entry||!Number.isInteger(qty)||qty<1||qty>9)throw Error('Bad line')
      sum+=entry.price*qty
    }
    if(Math.max(0,sum-(coupon?1000:0))!==total){stats.rejected++;return {error:'price'}}
    const signature=JSON.stringify([cart.latte,cart.bread,coupon,total])
    if(orders.has(key)){
      const old=orders.get(key)
      if(old.signature!==signature)return {error:'conflict'}
      stats.duplicates++
      return old.receipt
    }
    if(orders.size>=30)return {error:'limit'}
    const receipt={number:orders.size+1,total}
    orders.set(key,{signature,receipt});stats.placed++
    return receipt
  }
  return {call,stats}
}
