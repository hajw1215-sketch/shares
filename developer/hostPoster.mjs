// An approved poster brief runs on the host. Browsers receive data only.
import {providers} from './providers.mjs'

const titles=['첫 모금에 반한 밤','오늘, 첫 잔을 내립니다','달빛 아래 커피 한 잔']
const themes=['midnight','terracotta','forest']
export async function makePoster(env,publish,signal,engine=providers(env)){
  const ask=async input=>{
    signal.throwIfAborted()
    const model=engine.list.find(p=>!p.cloud&&!p.image)
    if(!model)throw Error('Start a local text model')
    const reply=await engine.prepare({mode:'chat',provider:model.id,lang:'en',input})(signal)
    signal.throwIfAborted()
    return reply.text.trim()
  }
  const emit=async data=>{signal.throwIfAborted();await publish(data)}
  const brief={brand:'달빛커피',product:'아이스 라테',offer:'오후 2시 – 5시   /   20% 할인'}
  await emit({step:1,...brief})
  const headline=await ask('Write one original poetic three to six word English slogan about moonlight and coffee for a cafe opening poster. No quotation marks, numbers, punctuation or explanation. One line.')
  const line=headline.split('\n')[0].replace(/[^a-zA-Z '-]/g,'').trim()
  if(!line||line.length>65)throw Error('Retry short copy')
  await emit({step:2,...brief,line})
  const choices=await ask('Art direct a premium coffee shop poster. Slogan: '+line+
    '. Select one headline (A = Love at first sip, B = Our first pour, C = Coffee in the moonlight), one palette (midnight, terracotta, forest) and a moon position (left or right). Return just a letter, the palette name and the position, separated by spaces.')
  const title=titles['ABC'.indexOf(choices.match(/\b[ABC]\b/i)?.[0]?.toUpperCase()||'C')]
  const theme=themes.find(v=>choices.toLowerCase().includes(v))||'midnight'
  const art={...brief,line,title,theme,left:/\bleft\b/i.test(choices)}
  await emit({...art,step:3})
  const finish=await ask('Choose a final treatment for this cafe poster: '+line+'. '+theme+' background. Return only one word: STARS for a starry sky, or ORBITS for a clean orbital design.')
  const result={...art,stars:!/orbit/i.test(finish),step:4}
  await emit(result)
  return result
}
