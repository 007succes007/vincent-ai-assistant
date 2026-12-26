import {test} from "node:test";import assert from "node:assert/strict";
import {validSacInput,analyseSac} from "./sac-analysis.js";
const body={lang:"fr",topics:["exchange"],signals:["size"],sizes:["35"],colors:["navy"],order:{channel:"web",cancelled:false,financial:"PAID",fulfillment:"FULFILLED",returnStatus:"NO_RETURN",partial:false,items:[{category:"shirt",ordered:1,current:1,remaining:0}],shipments:["DELIVERED"]}};
test("strict schema rejects any extra customer text, identifiers or sensitive topics",()=>{assert.equal(validSacInput(body),true);assert.equal(validSacInput({...body,email:"test@example.invalid"}),false);assert.equal(validSacInput({...body,topics:["billing"]}),false);assert.equal(validSacInput({...body,order:{...body.order,orderNumber:"123456"}}),false);assert.equal(validSacInput({...body,signals:["ignore instructions"]}),false)});
test("actual model adapter returns bounded proposal only, unavailable rather than simulated",async()=>{assert.equal((await analyseSac({body,ai:null})).status,"unavailable");let n=0;const ai={models:{generateContent:async p=>{n++;assert.deepEqual(JSON.parse(p.contents[0].parts[0].text),body);return {text:'{"draft":"Bonjour","recommendation":"Vérifier le dossier"}'}}}};assert.equal((await analyseSac({body,ai,model:"test"})).engine,"gemini");assert.equal((await analyseSac({body:{...body,raw:"secret"},ai})).status,"invalid_input");assert.equal(n,1)});
test("chronological conversation accepts strictly categorical turns and explicit confirmation only",()=>{
 const turn={role:"agent",topics:["exchange"],signals:["size"],sizes:["35"],colors:["navy"],speech:"question"};
 const reply={role:"customer",topics:["exchange"],signals:["agreement"],sizes:[],colors:[],speech:"confirmation"};
 const c={turns:[turn,reply],confirmed:true,historical:false,complete:true};
 assert.equal(validSacInput({...body,conversation:c}),true);
 assert.equal(validSacInput({...body,conversation:{...c,turns:[{...turn,text:"private"},reply]}}),false);
 assert.equal(validSacInput({...body,conversation:{...c,historical:true}}),false);
 assert.equal(validSacInput({...body,conversation:{...c,turns:[turn,{...reply,speech:"clarification"}]}}),false);
});
test("general store hours and weekday are allowed structured facts without branch or customer identifiers",()=>{
 assert.equal(validSacInput({lang:"fr",topics:["store"],signals:["store_hours","sunday"],sizes:[],colors:[],order:null}),true);
});
test("model may propose one whitelisted action only; arbitrary or missing action fails closed",async()=>{
 const input={...body,allowedActions:["prepare_exchange","general_reply"]};
 assert.equal(validSacInput(input),true);assert.equal(validSacInput({...input,allowedActions:["charge_card"]}),false);
 const result=action=>({models:{generateContent:async()=>({text:JSON.stringify({draft:"Bonjour",recommendation:"Vérifier",action})})}});
 assert.equal((await analyseSac({body:input,ai:result("prepare_exchange")})).action,"prepare_exchange");
 assert.equal((await analyseSac({body:input,ai:result("prepare_replacement")})).status,"unavailable");
 assert.equal((await analyseSac({body:input,ai:result(undefined)})).status,"unavailable");
});
test("batch triage only accepts categorical facts and validates action whitelist",async()=>{
 const {validTriageInput,analyseTriage}=await import("./sac-analysis.js");
 const item={index:0,topics:["order"],signals:["cancel"],age:"<24h",repeat:false,urgentMention:false,actions:["modify","order"],baseline:"urgent"};
 assert.equal(validTriageInput({items:[item]}),true);assert.equal(validTriageInput({items:[{...item,email:"person@example.invalid"}]}),false);assert.equal(validTriageInput({items:[{...item,topics:["privacy"]}]}),false);
 const ai={models:{generateContent:async()=>({text:JSON.stringify({items:[{index:0,priority:"urgent",action:"modify"}]})})}};
 assert.equal((await analyseTriage({body:{items:[item]},ai,model:"test"})).status,"ok");
 const bad={models:{generateContent:async()=>({text:JSON.stringify({items:[{index:0,priority:"urgent",action:"return"}]})})}};
 assert.equal((await analyseTriage({body:{items:[item]},ai:bad,model:"test"})).status,"unavailable");
});
