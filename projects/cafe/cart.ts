type Product={id:string,name:string,price:number,available:boolean}
type Cart=Record<string,number>
function amount(menu:Product[],cart:Cart,coupon:boolean):number{
  const sum=menu.reduce((n,p)=>n+(cart[p.id]?p.price:0),0)
  return Math.max(0,sum-(coupon?1000:0))
}
