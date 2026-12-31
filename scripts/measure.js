import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import {createHash} from "node:crypto";
import {execute,choose,params} from "../src/engine.js";
import {suite,digest,conditions} from "../src/suite.js";
import {model} from "../src/agents.js";
import {relay} from "../src/meko/relay.js";
const dir=process.argv[2]||"runs/round2";
if(!/^runs\/[a-z0-9-]+$/i.test(dir)) throw Error("Choose runs/<name>");
mkdirSync(dir,{recursive:true});
const refs=JSON.parse(readFileSync("runs/signoffs.json"));
const tags=await (await fetch("http://127.0.0.1:11434/api/tags")).json();
const weights=tags.models.find(t=>t.name===model)?.digest;
if(!weights)throw Error("Missing local model "+model);
const code=createHash("sha256");
for (const file of [
  "../src/engine.js", "../src/suite.js", "../src/meko/relay.js",
  "../src/cases.js", "../src/agents.js", "../src/meko/meko.js",
  "../src/meko/cloud.js", "./measure.js",
]) {
  code.update(readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n"));
}
const config={model,weights,params,digest,code:code.digest("hex")};
const file=dir+"/config.json";
if(existsSync(file)&&readFileSync(file,"utf8")!==JSON.stringify(config))throw Error("Model, dataset or code changed. Use a new folder.");
writeFileSync(file,JSON.stringify(config));
const cloud=await relay();
try {
 await choose("Warm up. Choose ready.",["ready"]);
 const schedule=[];
 for(let i=0;i<6;i++) for (const offset of [36,0,12,42,6,18,48,24,30]) schedule.push(suite[i+offset]);
 for (const [i,t] of schedule.entries()){
  const modes=conditions(t);
  for(let j=0;j<modes.length;j++){
   const mode=modes[(i+j+2)%modes.length];
   const path=dir+"/"+t.id+"."+mode+".json";
   if(existsSync(path))continue;
   const r=await execute(t,mode,cloud,refs);
   writeFileSync(path+".tmp",JSON.stringify(r));renameSync(path+".tmp",path);
   console.log(i+1,t.id,mode,r.ms,r.tokens,r.turns.map(x=>x.choice).join("/"),r.pass?"OK":Object.keys(r.checks).filter(k=>!r.checks[k]).join(","));
  }
 }
}finally{await cloud.close()}
