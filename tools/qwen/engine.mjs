import {getLlama,LlamaChatSession} from 'node-llama-cpp'
import {createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
const choices=[
 ['calculation','Repair calculation.',{expression:{type:'string'},diagnosis:{type:'string'}}],
 ['source','Debug TypeScript.',{target:{type:'string'},expression:{type:'string'},diagnosis:{type:'string'}}],
 ['boarding','Repair the boarding pass.',{mode:{enum:['fit','fixed']}}],
 ['workspace','Repair TypeScript.',{expression:{type:'string'}}],
 ['cafe','Repair the café website.',{amount:{enum:['single','quantity']},layout:{enum:['fixed','fluid']}}],
 ['dispatch','Repair a weighted interval planner.',{profit:{enum:['add','subtract']},boundary:{enum:['strict','inclusive']}}],
 ['checkout','Repair the checkout function.',{op:{enum:['add','sub']},floor:{type:'boolean'}}]]

// Optional CPU adapter. Never accept a model path or a prompt from a guest.
export async function createEngine(modelPath,{compact=false}={}){
 if(!modelPath) throw Error('Set SHARES_QWEN_GGUF to the local model file.')
 const hash=createHash('sha256')
 for await(const chunk of createReadStream(modelPath))hash.update(chunk)
 if(hash.digest('hex')!=='6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e')
   throw Error('Expected the reviewed Qwen2.5 1.5B Instruct Q4_K_M model.')
 const llama=await getLlama({gpu:false,build:'never',progressLogs:false})
 // Keep the text model off the GPU/CPU memory budget during vision trials.
 let model,seq
 async function release(){
   if(busy)throw Error('Text inference in progress')
   const old=model
   model=seq=undefined
   if(old)await old.dispose()
 }
 let busy=false
 async function ask(input,signal){
   const [project,,properties]=choices.find(([,prefix])=>input.startsWith(prefix))||[]
   if(!project||input.length>4000||busy)throw Error('Unavailable')
   busy=true
   let chat
   try{
     signal.throwIfAborted()
     if(!seq){
       model??=await llama.loadModel({modelPath,gpuLayers:0})
       const context=await model.createContext({contextSize:compact?1024:3072,batchSize:compact?32:256,threads:5,sequences:1})
       seq=context.getSequence()
       signal.throwIfAborted()
     }
     await seq.clearHistory()
     const grammar=await llama.createGrammarForJsonSchema({type:'object',properties,additionalProperties:false,required:Object.keys(properties)})
     chat=new LlamaChatSession({contextSequence:seq,systemPrompt:project==='calculation'?
       'Write a corrected TypeScript expression. No return keyword, variable declaration or semicolon. Explain why in the diagnosis field.':
       project==='source'?
       'Debug TypeScript. Output JSON: target is the faulty local variable name or function name for a return. expression is only the corrected right-hand side using variables in scope. No assignment, no return keyword, no semicolon. diagnosis is one short sentence.':
       project==='workspace'?
       'You fix TypeScript. Write a replacement return expression using the function arguments. Respond with one JSON field named expression. No return keyword, comments, backticks or semicolon.':
       'You are debugging a software regression. Read the intended behavior, existing source and failed cases. Choose the changes that correct both issues. Reply as a JSON object only.'})
     const text=await chat.prompt(input,{grammar,temperature:0,maxTokens:['source','calculation'].includes(project)?280:85,signal})
     return {text}
   }
   finally{chat?.dispose();busy=false}
 }
 return {release,list:[{id:'llama',model:'Qwen2.5-1.5B-Instruct'}],prepare:({input})=>signal=>ask(input,signal)}
}
