import React,{useState,useRef} from 'react'

const ink='#171a37', paper='#fff9ee', mint='#9ef1d2', plum='#4d4c74'
const Text=({x=24,y,size=16,weight=700,color=ink,spacing=0,anchor='start',children})=>
 <text x={x} y={y} fill={color} textAnchor={anchor} fontFamily="Arial,sans-serif" fontWeight={weight} fontSize={size} letterSpacing={spacing}>{children}</text>
function Strip({height,children}){
 return <svg xmlns="http://www.w3.org/2000/svg" width="416" height={height} viewBox={'0 0 416 '+height} aria-hidden="true">
   <rect width="416" height={height} fill={paper}/>{children}
 </svg>
}
function Sky(){
 return <Strip height={198}>
   <defs>
     <linearGradient id="orbitSky" x2="0" y2="1"><stop stopColor="#10152f"/><stop offset=".55" stopColor="#3e3a78"/><stop offset="1" stopColor="#ef908c"/></linearGradient>
     <radialGradient id="orbitHalo"><stop stopColor="#fdb77a" stopOpacity=".5"/><stop offset="1" stopColor="#fdb77a" stopOpacity="0"/></radialGradient>
   </defs>
   <rect width="416" height="198" fill="url(#orbitSky)"/>
   {Array.from({length:72},(_,i)=><circle key={i} cx={(i*113+17)%416} cy={(i*i*13+7*i)%154} r={i%4===0?1.2:.6} fill="#fff4dd" opacity={.45+i%5*.12}/>)}
   <circle cx="319" cy="100" r="108" fill="url(#orbitHalo)"/>
   <circle cx="319" cy="100" r="54" fill="#ffd89f"/>
   <path d="M194 63l52-31-46 33zM242 90l10-6-8 7z" fill="#f9cfc5"/>
   <path d="M0 169L42 145L82 160L178 138L222 152L272 120L326 145L383 107L416 120V198H0Z" fill="#6b5090"/>
   <path d="M0 158L42 169L93 158L165 172L222 162L285 139L335 159L416 135V198H0Z" fill="#393364"/>
   <g fill="#151731">
     <path d="M0 173 Q95 160 189 177 T416 159 V198H0Z"/>
     <path d="M268 178v-24a39 39 0 0 1 78 0v24z"/>
     <path d="M312 121l26-23 8 10-23 22z"/>
     <path d="M336 96l4-4 12 16-5 4z"/>
   </g>
   <path d="M275 151h65M284 151q3-26 21-32" fill="none" stroke="#9c83ae" strokeWidth="2"/>
   {[0,1,2,3].map(i=><rect key={i} x={281+i*15} y="158" width="7" height="7" rx="1" fill="#ffc688"/>)}
   <Text y={38} size={14} color={mint} spacing={3}>ORBIT   /   07</Text>
   <Text y={94} size={41} color={paper} spacing={-1}>Moonrise</Text>
   <Text y={126} size={17} color={paper} weight={400}>Summit Observatory</Text>
 </Strip>
}
function Action({name,note,onClick,primary=false}){
 const c=primary?mint:'#efece7'
 return <button type="button" aria-label={name} onClick={()=>onClick(name)}>
   <Strip height={62}>
     <rect x="20" y="2" width="376" height="54" rx="14" fill={c}/>
     <Text x={38} y={37} size={22}>{name}</Text>
     <Text x={335} y={35} anchor="end" size={16} color={plum} weight={400}>{note}</Text>
     <path d="M355 29h18m-7-7 7 7-7 7" stroke={ink} strokeWidth={2} fill="none"/>
   </Strip>
 </button>
}
export function Orbit({price,report=()=>{}}){
 const [state,set]=useState({page:'pick',seats:0,total:0})
 const pending=useRef(false)
 const {page,seats,total}=state
 async function press(button){
   if(pending.current)return
   pending.current=true
   try{
     const count={Solo:1,Duo:2,Crew:4}[button]
     const next=count?{page:'review',seats:count,total:await price(12,count)}:
       button==='Confirm'?{page:'booked',seats,total}:{page:'pick',seats:0,total:0}
     set(next)
     report({...next,button})
   }catch{report(null)}
   finally{pending.current=false}
 }
 return <div className="orbit" data-page={page} data-seats={seats} data-total={total}>
   <Sky/>
   {page==='pick'?<>
     <Strip height={108}>
       <Text y={32} size={14} color={plum} spacing={1}>NIGHT TOUR   /   20:30</Text>
       <Text y={78} size={29}>Choose a pass</Text>
       <Text x={392} y={76} size={17} anchor="end">$12 each</Text>
     </Strip>
     <Action name="Solo" note="1 guest" onClick={press}/>
     <Action name="Duo" note="2 guests" onClick={press}/>
     <Action name="Crew" note="4 guests" onClick={press}/>
   </>:<>
     <Strip height={page==='review'?170:232}>
       <Text y={48} size={31}>{page==='review'?'Review':'Booked'}</Text>
       <Text x={392} y={44} size={14} color={plum} anchor="end">20:30</Text>
       <Text y={84} size={19} weight={400}>{seats} {seats===1?'guest':'guests'}   ×   $12</Text>
       <path d="M24 105h368" stroke="#c3bebd" strokeDasharray="5 4"/>
       <Text y={148} size={22}>Total</Text>
       <Text x={391} y={150} size={38} anchor="end">{'$'+total}</Text>
       {page==='booked'&&<Text y={200} size={17} color={plum}>Sample pass issued · No payment</Text>}
     </Strip>
     {page==='review'?<>
       <Action name="Confirm" note="Test booking" primary onClick={press}/>
       <Action name="Back" note="Change pass" onClick={press}/>
     </>:<Action name="Restart" note="New booking" primary onClick={press}/>}
   </>}
   <Strip height={28}><Text x={208} y={16} size={11} anchor="middle" spacing={2} color={plum}>SHARES    /    DEMO ONLY</Text></Strip>
 </div>
}
