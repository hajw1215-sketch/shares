type Product={id:string,name:string,price:number,available:boolean}
type Cart=Record<string,number>
function lineTotal(unitPrice:number, quantity:number):number{
  return quantity?unitPrice:0
}
function amount(menu:Product[],cart:Cart,coupon:boolean):number{
  const sum=menu.reduce((n,p)=>n+lineTotal(p.price,cart[p.id]||0),0)
  return Math.max(0,sum-(coupon?1000:0))
}
