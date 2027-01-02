import {propose} from '../workspace/project.mjs'
import {oracle} from '../workspace/host.mjs'
import {patch} from '../workspace/core.mjs'
import {inspect} from './boarding.mjs'

// Legacy browsers can only paint a fixed or a target-sized buffer.
// Lower a verified host repair to the existing renderer, never send model code.
export async function repairWidth(engine,measurement,signal){
 const {target,passed}=inspect({target:measurement.target,buffer:measurement.buffer,edge:measurement.edge},'fixed')
 if(passed)throw Error('No failure')
 const entry='width.ts'
 const files={[entry]:'export function solve(targetWidth: number): number {\n  return 1024\n}\n'}
 const widths=[...new Set([1024,target,320,768,1023,1025,1440,1920,2560,3840])]
 const cases=widths.map(n=>[n])
 const before=await oracle({files,entry,cases})
 if(before.values[1]!==measurement.buffer)throw Error('Baseline mismatch')
 const repair={file:entry,line:2,contract:'The canvas buffer width must equal the requested targetWidth in physical pixels, for every device. Do not use a fixed size. Use a single parameter as the expression.'}
 const edit=await propose(engine,{cases,expected:widths,repair},files,before.values,signal)
 signal.throwIfAborted()
 // The existing protocol can represent identity exactly, not arbitrary functions.
 if(!/^  return (?:targetWidth|\(targetWidth\))$/.test(edit.after))throw Error('No equivalent renderer')
 const after=await oracle({files:patch(files,edit),entry,cases})
 if(!widths.every((w,i)=>after.values[i]===w))throw Error('Width regression')
 signal.throwIfAborted()
 return {mode:'fit',method:'local-source',edit,widths,before:before.source,after:after.source,compiled:after.digest}
}
