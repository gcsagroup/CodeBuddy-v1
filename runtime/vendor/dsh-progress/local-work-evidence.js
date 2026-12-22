/** Reduce tool arguments to bounded work facts before transcript bodies are discarded.
 * Neither file contents nor output text are persisted by this module. */
import {createHash} from 'node:crypto'
const hash=text=>createHash('sha256').update(text).digest('hex').slice(0,24)
const mutations=new Set(['write','write_file','edit','edit_file','apply_patch'])
function parse(raw){try{return typeof raw==='string'?JSON.parse(raw):raw??{}}catch{return{patch:String(raw??'')}}}
// Polling for a teammate's output can take minutes. Waiting and inspecting
// file sizes alone must not count as another implementation step.
function passivePoll(command) {
 if(!/^\s*sleep\s+[\d.]+[smh]?\s*(?:$|&&|;|\n)/u.test(command) ||
    /[><$`()]/u.test(command))return false
 return command.split(/(?:&&|;|\n|\|)/u).every(part=>!part.trim() ||
   /^\s*(?:sleep|wc|ls|head|tail|stat|grep|rg|ps|pwd|cat|test|date|echo)(?:\s|$)/u.test(part))
}
export function localWorkFacts(name,raw){
 const args=parse(raw),command=String(args.command??args.cmd??'').slice(0,8192)
 const body=String(args.content??args.contents??args.new_string??args.new_text??args.replacement??args.patch??args.input??'')
 const target=String(args.file_path??args.path??'')
 const selectors=['url','query','pattern','name','offset','start_line','end_line','limit'].map(key=>String(args[key]??'').slice(0,4096))
 const fingerprint=hash(JSON.stringify([name,target,selectors,command,body.length,hash(body),hash(String(args.old_string??args.old_text??''))]))
 const mutation=mutations.has(name)
 const lines=body?body.split('\n',4097).length:0
 const credit=mutation&&body?Math.min(3.5,.5+Math.log2(1+Math.max(body.length/160,lines/4))*.45):1
 const syntax=/\b(?:node(?:js)?\s+--check|(?:tsc|eslint|ruff|mypy)\b|(?:lint|typecheck|compileall)\b)/iu.test(command)
 const runner=command.trim().replace(/^(?:[\w-]+=\S+\s+)*/u,'')
 const tests=/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|check|verify)(?::\S+)?|(?:pnpm\s+(?:exec\s+)?|npx\s+)?(?:vitest|jest)|node(?:js)?\s+(?:--test|\S+\.(?:test|spec|check)\.[cm]?[jt]s)|pytest|python3?\s+-m\s+(?:unittest|pytest)|(?:cargo|go|dotnet)\s+test)(?:\s|$)/iu.test(runner)
 // Diagnostics, quoted examples, masked exits and truncated shell programs
 // are insufficient evidence for a verification bonus.
 const direct = ['bash','exec_command','pwsh'].includes(name) &&
   command.length < 8192 && !/[;&|\n\r`]/u.test(command) &&
   !/(?:^|\s)(?:echo|exec|--help|--listTests|--collect-only|--dry-run|-e|--eval|--print)(?=\s|=|$)/iu.test(command)
 const checkKey=direct&&tests&&!syntax?hash(JSON.stringify([name,args.cwd??args.workdir??'',command.trim()])):null
 const polling=['bash','exec_command','pwsh'].includes(name) && command.length<8192 && passivePoll(command)
 return{fingerprint,credit,checkKey,polling,mutates:mutation,targetKey:mutation&&target?hash(target):null,mutation:['write','write_file'].includes(name)&&body.length>0,verification:syntax?1:checkKey?2:0}
}
/** Exit success is required by the caller. Labels are never proof of acceptance. */
export function localVerificationGrade(facts,output=''){
 if(facts?.verification!==2)return facts?.verification??0
 const text=String(output).slice(-8192)
 if (/(?:^|\n)\s*#\s*(?:fail\s+[1-9]\d*|pass\s+0)\b|\b[1-9]\d*\s+(?:tests?\s+)?failed\b|\bno tests (?:found|ran)\b/iu.test(text))return 0
 const counts=[...text.matchAll(/(?:#\s*pass\s+(\d+)|\b(\d+)\s+(?:passed|tests? passed)\b)/giu)].map(m=>Number(m[1]??m[2]))
 return Math.max(0,...counts)>=5?3:2
}
