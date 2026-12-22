// Isolated Railway test service. Never import server.js or Shopify integrations.
import http from "node:http";
import {timingSafeEqual} from "node:crypto";
import {createReadOnlyCatalog, fixtureCatalog, adviseReplacement} from "./replacement-advisor.js";
import {createSupportHandler} from "./customer-support.js";

const port=Number(process.env.PORT)||8080;
const code=process.env.VINCENT_TEST_ACCESS_CODE||"";
const protectedMode=code.length>=16;
const hasGemini=protectedMode&&Boolean(process.env.VINCENT_TEST_GEMINI_API_KEY);
const model=hasGemini?(process.env.VINCENT_TEST_GEMINI_MODEL||"gemini-2.5-flash"):"fixture-v1";
const liveCatalog=createReadOnlyCatalog();
const catalog=protectedMode&&liveCatalog.configured?liveCatalog:fixtureCatalog;
const actualAI=hasGemini?new (await import("@google/genai")).GoogleGenAI({apiKey:process.env.VINCENT_TEST_GEMINI_API_KEY}):null;
const simAI={models:{generateContent:async({config,contents})=>{
  const en=config.systemInstruction.includes("Langue : EN");
  const input=String(contents?.at(-1)?.parts?.[0]?.text||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const returns=/\b(?:retour(?:ner|s)?|remboursement|return(?:s|ing)?|refund)\b/.test(input);
  const exchange=/\b(?:echange(?:r|s)?|exchange(?:s|ing)?|remplacement|replacement)\b/.test(input);
  const size=/\b(?:taille|size|fit|coupe|serre|tight|large|loose)\b/.test(input);
  const text=returns&&exchange?(en?"I can help with either option. Choose the item in Customer Care, then select a refund or exchange.":"Je peux vous guider pour les deux options. Choisissez l’article concerné dans Customer Care, puis le remboursement ou l’échange.")
    :returns?(en?"Of course, I can guide you through your return. Use Return an item to view eligible items and choose the refund option.":"Bien sûr, je peux vous aider avec votre retour. Utilisez Retourner un article pour consulter les articles admissibles et choisir le remboursement.")
    :exchange||size?(en?"I can help you find another size or colour. Use the exchange options in Customer Care to see available replacements.":"Je peux vous aider à trouver une autre taille ou couleur. Consultez les options d’échange dans Customer Care pour voir les remplacements disponibles.")
    :(en?"I can help you with tracking, a return or an exchange. What would you like to do?":"Je peux vous accompagner pour le suivi d’une commande, un retour ou un échange. Que souhaitez-vous faire ?");
  return {text:(en?"TEST — ":"TEST — ")+text};
}}};
const handler=createSupportHandler({ai:actualAI||simAI,model});
function authorized(req){
 if(!protectedMode)return !hasGemini&&!catalog.configured;
 const actual=Buffer.from(req.headers.authorization||"");
 const expected=Buffer.from("Bearer "+code);
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
function send(res,status,data){res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data));}
const server=http.createServer(async(req,res)=>{
  if(req.method==="GET"&&(req.url==="/health"||req.url==="/"))return send(res,200,{status:"ok",mode:"isolated-test",model:hasGemini?"gemini":"simulated",shopify:catalog.configured?"read-only":false,transactions:false,protected:protectedMode});
  if(req.method!=="POST"||!["/test/support","/test/replacements","/test/replacement-verify"].includes(req.url))return send(res,404,{status:"not_found"});
  if(!authorized(req))return send(res,401,{status:"unauthorized"});
  try{
    let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>12000)return send(res,413,{status:"invalid_input"});}
    const body=JSON.parse(raw);let status=200;
    if(req.url==="/test/replacements")try{return send(res,200,await adviseReplacement({body,catalog,ai:actualAI,model}));}catch(error){console.warn("[TEST] Recommendation unavailable",error.message==="catalog_scope_rejected"?"scope_rejected":"request_failed");return send(res,503,{status:"unavailable"});}
    if(req.url==="/test/replacement-verify")try{const product=await catalog.verify(body.category,body.variantId);return product?send(res,200,{status:"ok",product}):send(res,404,{status:"not_available"});}catch{return send(res,503,{status:"unavailable"});}
    return await handler({body},{set:(k,v)=>res.setHeader(k,v),status(n){status=n;return this;},json(data){return send(res,status,data);}});
  }catch{return send(res,400,{status:"invalid_input"});}
});
server.listen(port,"::",()=>console.log("Vincent isolated test listening",port));
