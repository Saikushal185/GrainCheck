import {topics,contracts,corrections,conditions} from "./suite.js";
import {model,documents,rank} from "./agents.js";
import {aggregate,oracle} from "./cases.js";
export const params={temperature:0,seed:42,num_ctx:2048,num_predict:48};
export const catalog=[...documents,...corrections.map(c=>c.text.split(". ")[0]+".")];
export function search(phrase){
 const words=s=>new Set(s.toLowerCase().match(/[a-z]+/g));
 const q=words(phrase);
 const score=d=>[...words(d)].filter(w=>q.has(w)).length+(d.toLowerCase().includes(phrase.toLowerCase())?3:0);
 const candidates=[...documents,...corrections.map(c=>c.text)];
 return candidates.sort((a,b)=>score(b)-score(a))[0];
}
export async function choose(prompt,choices){
 const resp=await fetch("http://127.0.0.1:11434/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
 signal:AbortSignal.timeout(90000),body:JSON.stringify({model,options:params,stream:false,format:{type:"string",enum:choices},
 messages:[{role:"user",content:prompt}]})});
 if(!resp.ok)throw Error("Ollama returned "+resp.status);
 const r=await resp.json();
 const choice=JSON.parse(r.message.content);
 if(!choices.includes(choice)||!r.prompt_eval_count||!r.eval_count) throw Error("Invalid agent output");
 return {choice,input:r.prompt_eval_count,output:r.eval_count,modelMs:r.total_duration/1e6};
}
export function parseFilters(question){
 const week=Number(question.match(/\bweek (\d+)\b/i)?.[1]);
 const minimum=Number(question.match(/at least (\d+)/i)?.[1]);
 if(![1,2,3].includes(week)||!minimum) throw Error("Explicit week and minimum required");
 return {week,minimum};
}
export async function execute(t,mode,cloud,refs,notify=()=>{},predict=choose){
 if(!conditions(t).includes(mode))throw Error("Unknown condition");
 const remote=mode==="meko"||mode==="cold";
 if(remote&&!cloud)throw Error("No Meko connection");
 const start=performance.now(),elapsed=()=>Math.round(performance.now()-start);
 const trace=remote?await cloud.start("V2 "+t.id+" / "+mode):null;
 const source=remote?await cloud.read(t,trace,refs,mode==="cold"):mode==="full"?{source:"full history",text:catalog.join("\n")}:{source:"word overlap",text:search(t.phrase)};
 const retrieveMs=elapsed();
 const turns=[],logs=[],history=[];
 notify({phase:"context",source:source.source,ms:retrieveMs});
 async function turn(role,context,instruction,choices){
  const prompt=[mode==="full"?[source.text,...history].join("\n"):context,instruction,"Respond with the matching word: "+choices.join(" or "),"Request: "+t.question.split("?")[0]+"?"].join("\n");
  const rec={role,prompt,...await predict(prompt,choices)};
  turns.push(rec);
  history.push(instruction,role+" selected "+rec.choice);
  notify({phase:role,choice:rec.choice,tokens:rec.input+rec.output,ms:elapsed()});
  if(remote)logs.push(cloud.record(trace,rec).then(id=>({id}),error=>({error})));
  return rec.choice;
 }
 const metric=await turn("steward",source.text,"Select the metric for '"+t.phrase+"'. Use any shift glossary definition for this exact term. Otherwise match the meaning of the request.",topics);
 const contract=contracts[metric];
 const handoff="Approved metric: "+metric+" ("+contract.event+" per "+contract.population+" "+contract.unit+").";
 history.push(handoff);
 const group=await turn("analyst",handoff,"Which grouping is requested for the SQL query?",["carrier","hub"]);
 const {week,minimum}=parseFilters(t.question);
 const plan={...contract,group,week};
 const table=aggregate(plan);
 const rows=table.data;
 const brief="SQL groups: "+group+" / "+metric+"\nname,issues,eligible\n"+rows.map(x=>[x.name,x.issues,x.eligible].join(",")).join("\n");
 history.push(brief);
 const rule=await turn("reviewer",brief,"Classify the ranking criterion. Use rate for 'rate', 'percentage' or 'share'. Use count for 'count', 'total', 'most cases' or 'number'.",["count","rate"]);
 const decision=rank("analyst result "+JSON.stringify(plan)+" SQL rows "+JSON.stringify(rows),{group,minimum,rank:rule});
 const answerMs=elapsed();
 notify({phase:"decision",decision,ms:answerMs});
 const receipts=await Promise.all(logs);
 if(receipts.some(r=>r.error))throw receipts.find(r=>r.error).error;
 const ms=elapsed();
 const gold=oracle(t);
 const checks={definition:metric===t.topic&&["population","unit","event"].every(k=>gold[k]===plan[k]),
 scope:group===t.group&&plan.week===t.week,ranking:rule===(t.byCount?"count":"rate"),
 answer:["name","issues","eligible"].every(k=>decision[k]===gold[k])};
 return {id:t.id,mode,turns,plan,rows,sql:table.sql,decision,gold,checks,pass:Object.values(checks).every(Boolean),
 tokens:turns.reduce((a,x)=>a+x.input+x.output,0),ms,answerMs,retrieveMs,source,receipts,trace:trace?.id};
}
