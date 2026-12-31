import {corrections} from "../suite.js";
import {model} from "../agents.js";
import {connect} from "./meko.js";
export async function relay(){
 const m=await connect();
 const stamp=(id,role)=>({conversation_id:id,agent_id:"graincheck:"+role});
 async function teach(note){
  const trace=await m.start("Shift signoff / "+note.alias);
  const lead=stamp(trace.id,"lead");
  const saved=await m.call("memory_add",{...lead,text:note.text});
  if(!saved.results[0]?.id) throw Error("Shift approval was not persisted");
  await m.call("conversation_add_message",{...stamp(trace.id,"team"),input:"Approve terminology for the next shift: "+note.alias,output:note.text});
  return {session:trace.id,memory:saved.results[0].id};
 }
 async function read(t,trace,refs,cold){
  if(t.alias&&!cold){
   const ref=refs[t.alias];
   if(!ref || ref.session===trace.id)throw Error("First run the shift approval session");
   const {results}=await m.call("memory_search",{...stamp(trace.id,"steward"),query:t.alias+" shift glossary",run_id:ref.session,limit:5});
   const match=results.find(r=>r.id===ref.memory&&r.agent_id==="graincheck:lead");
   if(!match?.memory)throw Error("Missing prior signoff for "+t.alias);
   return {source:"memory_search",text:match.memory,ref:match.id,session:ref.session};
  }
  const {results}=await m.call("knowledgebase_search",{...stamp(trace.id,"steward"),query:t.phrase,limit:1});
  if(!results[0]?.chunk_text)throw Error("No indexed policy returned");
  return {source:"knowledgebase_search",text:results[0].chunk_text,ref:results[0].document_id};
 }
 async function record(trace,turn){
  const content=turn.role+" → "+turn.choice;
  const {message_id}=await m.call("conversation_add_message",{...stamp(trace.id,"team"),input:turn.prompt,output:content});
  if(!message_id) throw Error("Missing message id");
  const usage=await m.call("track_token_usage",{conversation_id:trace.id,name:"graincheck."+turn.role,input_tokens:turn.input,output_tokens:turn.output,total_tokens:turn.input+turn.output,model,message_id});
  if(!usage.recorded)throw Error("Missing usage acknowledgement");
  return message_id;
 }
 return {start:m.start,close:m.close,teach,read,record};
}
