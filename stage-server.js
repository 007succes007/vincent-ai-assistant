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
// Diagnostics are bounded and never log tokens, raw requests, or response bodies.
const qaService=process.env.RAILWAY_SERVICE_NAME==="vincent-ai-test";
const qaFetch=async(url,options)=>{
 const auth=String(url).endsWith("/admin/oauth/access_token");
 let operation=auth?"auth":"graphql";
 if(!auth){try{operation=JSON.parse(options.body).query.match(/^query\s+(QA[A-Za-z]+)/)?.[1]||"graphql";}catch{}}
 const result=await fetch(url,options);
 if(qaService){
  let errors=[];
  if(!auth){
   try{
    const body=await result.clone().json();
    errors=(body.errors||[]).slice(0,4).map(e=>{
     const code=String(e.extensions?.code||"").replace(/[^A-Za-z_]/g,"").slice(0,40);
     const field=String(e.extensions?.fieldName||"").replace(/[^A-Za-z0-9_]/g,"").slice(0,60);
     return {code,field};
    });
   }catch{}
  }
  console.log("[QA-CATALOG] "+JSON.stringify({operation,http:result.status,errors}));
 }
 return result;
};
const liveCatalog=createReadOnlyCatalog({fetchImpl:qaFetch});
const catalog=protectedMode&&liveCatalog.configured?liveCatalog:fixtureCatalog;
const actualAI=hasGemini?new (await import("@google/genai")).GoogleGenAI({apiKey:process.env.VINCENT_TEST_GEMINI_API_KEY}):null;
const simAI={models:{generateContent:async({config,contents})=>{
  const en=config.systemInstruction.includes("Langue : EN");
  const input=String(contents?.at(-1)?.parts?.[0]?.text||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const returns=/\b(?:retour(?:ner|s)?|remboursement|return(?:s|ing)?|refund)\b/.test(input);
  const exchange=/\b(?:echange(?:r|s)?|exchange(?:s|ing)?|remplacement|replacement)\b/.test(input);
  const size=/\b(?:taille|size|fit|coupe|serre|tight|large|loose)\b/.test(input);
  const text=returns&&exchange?(en?"Choose the item, then a refund or an exchange.":"Choisissez l’article, puis le remboursement ou l’échange.")
    :returns?(en?"Choose Return an item to get started.":"Cliquez sur Retourner un article pour commencer.")
    :exchange||size?(en?"Let's find the right fit. Choose Exchange an item.":"Trouvons la bonne taille. Choisissez Échanger un article.")
    :(en?"What can I help you with?":"Que puis-je faire pour vous ?");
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
    if(req.url==="/test/replacements")try{return send(res,200,await adviseReplacement({body,catalog,ai:actualAI,model}));}catch(error){console.warn("[TEST] Recommendation unavailable",JSON.stringify(safeErrorCode(error)));return send(res,503,{status:"unavailable"});}
    if(req.url==="/test/replacement-verify")try{const product=await catalog.verify(body.category,body.variantId);return product?send(res,200,{status:"ok",product}):send(res,404,{status:"not_available"});}catch{return send(res,503,{status:"unavailable"});}
    return await handler({body},{set:(k,v)=>res.setHeader(k,v),status(n){status=n;return this;},json(data){return send(res,status,data);}});
  }catch{return send(res,400,{status:"invalid_input"});}
});
function safeErrorCode(error){
 const known=["catalog_auth","catalog_unavailable","catalog_scope_rejected","catalog_not_configured","model_response","not_allowed"];
 return {code:known.includes(error?.message)?error.message:"other",http:Number.isInteger(error?.status)?error.status:null,name:["TimeoutError","AbortError","TypeError","Error","ApiError","SyntaxError"].includes(error?.name)?error.name:"unknown"};
}
async function qaAdvisorSmoke(){
 if(!qaService||!protectedMode||!catalog.configured||!actualAI)return;
 try{
  const c=await adviseReplacement({body:{category:"shirt",message:"Je souhaite échanger ma chemise pour une chemise à manches longues, taille L, plutôt sobre. Proposez-moi une option disponible.",language:"FR",topic:"returns",history:[]},catalog,ai:actualAI,model});
  console.log("[QA-ADVISOR] "+JSON.stringify({status:c.status,engine:c.engine,stock:c.stock,count:c.products?.length||0}));
 }catch(e){console.warn("[QA-ADVISOR] FAIL "+JSON.stringify(safeErrorCode(e)));}
}
server.listen(port,"::",()=>{console.log("Vincent isolated test listening",port);void qaAdvisorSmoke();});
