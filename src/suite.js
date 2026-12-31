import {handbook, tasks, rows} from "./cases.js";
import {createHash} from "node:crypto";

// Operational contracts. A selected metric is compiled into an allowlisted query.
// The independent test oracle lives in cases.js and never builds prompts.
export const contracts = {
  promise:{event:"late",population:"delivered",unit:"order"},
  dispatch:{event:"slow",population:"shipped",unit:"order"},
  scan:{event:"unscanned",population:"shipped",unit:"order"},
  damage:{event:"broken",population:"delivered",unit:"item"},
  refund:{event:"credited",population:"delivered",unit:"item"},
  packing:{event:"wrong",population:"shipped",unit:"item"}
};
export const topics=Object.keys(contracts);
const descriptions={
 promise:["arrivals beyond the promised day","packages arriving after their due date","customer commitments missed","deliveries past the ETA"],
 dispatch:["missed warehouse handoff deadlines","orders that left the depot behind schedule","slow outbound handoffs","warehouse delays before pickup"],
 scan:["shipments without a carrier scan","parcels missing their first tracking event","packages with no courier scan","missing tracking scans"],
 damage:["broken items at delivery","merchandise damaged in transit","items arriving in pieces","cracked products received by customers"],
 refund:["items credited to buyers","goods that triggered a reimbursement","lines where customers got their money back","purchase credits issued"],
 packing:["incorrect items in outbound parcels","products that did not match the pick list","wrong SKUs sent","mistakes when picking merchandise"]
};
// Synthetic shift-lead amendments. These teach terminology, never a winning group or numbers.
const aliases={promise:"Blue slip",dispatch:"Red clock",scan:"Quiet lane",damage:"Amber card",refund:"Silver ticket",packing:"Purple dot"};
export const corrections=topics.map(topic=>({topic,alias:aliases[topic],
 text:"Shift glossary v2 | "+aliases[topic]+" means the "+topic+" metric. "+handbook[topic]}));
const desc=(n,group,week,phrase,byCount,min)=>{
 const ask=byCount?"the most cases of":"the highest rate of";
 return [
 "Which "+group+" had "+ask+" "+phrase+" in week "+week+"?",
 "Week "+week+" review: rank each "+group+" by "+(byCount?"total":"percentage of")+" "+phrase+". Which came first?",
 "For week "+week+", identify the "+group+" with "+(byCount?"the largest number":"the largest share")+" of "+phrase+".",
 "Looking at "+phrase+" in week "+week+", which "+group+" led by "+(byCount?"absolute count":"rate")+"?"
 ][n%4]+" Require at least "+min+" eligible units.";
};
const derived=[];
for(let i=0;i<7;i++) for(const [j,topic] of topics.entries()){
 const alias=i>=4?aliases[topic]:null;
 const phrase=alias||descriptions[topic][i];
 const week=1+(i+j)%3, group=(i+j)%2?"carrier":"hub", minimum=[20,31,45,27,38,22,32][i];
 const byCount=(i+Math.floor(j/2))%2===0;
 derived.push({id:topic+"-"+group+"-"+(i+1),kind:alias?"memory":"paraphrase",topic,group,week,minimum,byCount,alias,phrase,
 question:desc(i+j,group,week,phrase,byCount,minimum)});
}
export const suite=[...tasks.map(t=>({...t,kind:"pilot",phrase:t.topic+" policy",alias:null})),...derived];
export const digest=createHash("sha256").update(JSON.stringify({suite,contracts,corrections,handbook,rows})).digest("hex");
export const modes=["full","keyword","meko"];
export const conditions=t=>t.alias?[...modes,"cold"]:modes;
