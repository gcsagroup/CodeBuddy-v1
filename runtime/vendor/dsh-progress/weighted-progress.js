/** Stable plan identity and bounded contributions; the clock never advances an item. */
export const planKey = items => JSON.stringify(items.map(item=>[item.id??null,item.content,...(item.ownerId?[item.ownerId]:[])]))
/** Worker counts are not a checklist, including records written by older builds. */
export const hasTaskPlan = view => (view.plan?.total ?? view.projectBar?.total ?? 0)>0 && !(view.projectBar?.mode==='agents'&&!view.plan?.items?.length)
/** RC4's ownerName is an agent path. Display labels are not identities. */
export function taskOwner(item, children=[]) {
 if(item.ownerId) return children.find(child=>child.id===item.ownerId)
 if(!item.owner) return undefined
 const exact=children.find(child=>child.id===item.owner)
 if(exact)return exact
 const matches=children.filter(child=>child.label===item.owner)
 return matches.length===1?matches[0]:undefined
}
/** A board wholly assigned to children cannot prove the lead's project is done. */
export const planCoverage=(items=[],children=[])=>items.length&&children.length&&items.every(item=>taskOwner(item,children))?'delegated':'checklist'
export function normalizeWeights(weights,length) {
 if(!Array.isArray(weights)||weights.length!==length||!length||weights.some(value=>!Number.isFinite(value)||value<=0))return null
 const sum=weights.reduce((a,b)=>a+b,0)
 return Number.isFinite(sum)&&sum>0?weights.map(value=>value/sum):null
}
export function weightedPlan(items,model) {
 const weights=model?.planKey===planKey(items)?normalizeWeights(model.weights,items.length):null
 const fractions=items.map((item,index)=>item.status==='completed'?1:item.status==='in_progress'&&weights&&Number.isFinite(model?.fractions?.[index])?Math.max(0,Math.min(.95,model.fractions[index])):0)
 return {weights,fractions,percent:items.reduce((sum,_,index)=>sum+fractions[index]*(weights?.[index]??1/Math.max(1,items.length)),0)}
}
