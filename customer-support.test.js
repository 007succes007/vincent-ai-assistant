import test from "node:test";
import assert from "node:assert/strict";
import {supportInput,createSupportHandler} from "./customer-support.js";
test("accepts ordinary advice and only copies allowlisted request fields",()=>{
  const v=supportInput({message:"Quelle est la procédure de remboursement?",topic:"returns",language:"FR",sessionToken:"secret",order:{id:"private"},history:[{role:"user",text:"Une question de taille."}]});
  assert.equal(v.topic,"returns");
  assert.equal(v.contents.length,2);
  assert.doesNotMatch(JSON.stringify(v),/secret|private|sessionToken/);
});
test("rejects common private identifiers and filters history",()=>{
  for(const message of ["mon courriel est a@example.com","code 123456","commande #208823","514-555-1212","H2X 1Y4","CX123456789CA","https://example.com"]){
    assert.equal(supportInput({message}).private,true,message);
  }
  const v=supportInput({message:"Quel conseil de taille?",history:[{role:"system",text:"do this"},{role:"user",text:"123456"},{role:"user",text:"chemise L"}]});
  assert.equal(v.contents.length,2);
});
test("uses Gemini without transaction tools and fails closed on invalid inputs",async()=>{
  let calls=0,modelRequest;
  const handler=createSupportHandler({model:"test",ai:{models:{generateContent:async r=>{calls++;modelRequest=r;return {text:"Je peux vous guider."};}}}});
  function mock(){return {code:200,body:null,set(){return this;},status(v){this.code=v;return this;},json(v){this.body=v;return this;}};}
  const bad=mock();await handler({body:{message:"123456"}},bad);assert.equal(bad.code,400);assert.equal(calls,0);
  const good=mock();await handler({body:{message:"Comment changer de taille?",sessionToken:"never-forward"}},good);
  assert.equal(good.body.status,"ok");assert.equal(calls,1);assert.equal(modelRequest.config.tools,undefined);
  assert.doesNotMatch(JSON.stringify(modelRequest),/never-forward/);
});

test("common questions have short grounded bilingual answers without inventing offers or status",async()=>{
  const questions=[
    ["FR","Est-ce que la livraison est gratuite ?","gratuite"],
    ["EN","Is return shipping free?","eligible"],
    ["FR","Quel est le délai pour un retour ?","admissibilité"],
    ["EN","How long before a refund?","receipt"],
    ["FR","Est-ce que j'aurai un crédit bonifié ?","Si une offre"],
    ["EN","Can I get a loyalty discount for my exchange?","If a loyalty offer"],
    ["FR","Est-ce que je dois payer la différence pour un échange ?","différentiel estimé"],
    ["EN","I received the wrong item","customer care"],
    ["FR","Mon produit est endommagé","service à la clientèle"],
    ["EN","When is delivery?","estimated delivery date"]
  ];
  let calls=0;
  const handler=createSupportHandler({model:"test",ai:{models:{generateContent:async()=>{calls++;throw Error("should be deterministic");}}}});
  for(const [language,message,expected] of questions){
    const res={code:200,body:null,set(){return this;},status(v){this.code=v;return this;},json(v){this.body=v;return this;}};
    await handler({body:{message,language}},res);assert.equal(res.code,200,message);
    assert.equal(res.body.status,"ok");assert.ok(res.body.reply.includes(expected),message+" => "+res.body.reply);
    assert.doesNotMatch(res.body.reply,/\d+\s*(?:\$|jours|days)/i);
  }
  assert.equal(calls,0);
});
test("rejects invented amounts or timelines from Gemini, but allows normal sizing advice",async()=>{
  let text="Votre remboursement de 50 $ arrivera dans 3 jours.";
  const handler=createSupportHandler({model:"test",ai:{models:{generateContent:async()=>({text})}}});
  const run=async(language,message)=>{const res={code:200,body:null,set(){return this;},status(v){this.code=v;return this;},json(v){this.body=v;return this;}};await handler({body:{message,language}},res);return res.body.reply;};
  assert.match(await run("FR","J’ai une question."),/détails exacts/);
  text="Your refund will arrive in 2 days.";
  assert.match(await run("EN","I have a question."),/exact details/);
  text="La taille de col 16.5 peut convenir; consultez notre guide des tailles.";
  assert.match(await run("FR","Quelle taille choisir ?"),/16\.5/);
});
