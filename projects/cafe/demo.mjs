import {shop} from './orders.mjs'
const orders=shop(),{port1,port2}=new MessageChannel()
port1.onmessage=({data:{call,payload}})=>{
 if(!call)return
 try{port1.postMessage({call,reply:orders.call(payload)})}
 catch{port1.postMessage({call,reply:{error:'order'}})}
}
window.postMessage('manual',location.origin,[port2])
