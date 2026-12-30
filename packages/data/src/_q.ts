import { dateAt, formatDate, step, commandDelay, officerCoverage, trainingOf, pilotTraining, coordinationBonus } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s:any=createInitialState(loadScenario(process.argv[2]!));if(process.env.SEED)s.rngState=Number(process.env.SEED);
const T=["GER","SOV","USA","ENG","FRA","JAP","ITA","POL","CHI"];
const date=()=>formatDate(dateAt(s.startDate,s.tick)).slice(0,10);
const show=()=>console.log(date(),T.filter(t=>s.economy[t]).map(t=>{const e=s.economy[t];const us=(Object.values(s.units) as any[]).filter(u=>u.owner===t);const ws=(Object.values(s.wings) as any[]).filter(u=>u.owner===t);const m=(a:any[])=>a.length?Math.round(a.reduce((x,u)=>x+(u.experience??0),0)/a.length):0;return `${t} ${us.length}/${ws.length} off${Math.round(100*officerCoverage(s,t))} ${commandDelay(s,t)}h tr${Math.round(trainingOf(s,t))}/${Math.round(pilotTraining(s,t))} x${m(us)}/${m(ws)} ${e.trainingLevel}`}).join(" | "));
show();
while(date()<(process.argv[3]??"1939-01-01")){for(const e of step(s) as any[]) if(["capitulated","armistice"].includes(e.type))console.log(date(),e.type,e.nation); if(s.tick%(24*91)===0)show();}
