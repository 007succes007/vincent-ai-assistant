// Isolated Railway test service. Never import server.js or Shopify integrations.
import http from "node:http";
import {createSupportHandler} from "./customer-support.js";

const port=Number(process.env.PORT)||8080;
const model="fixture-v1";
const ai={models:{generateContent:async({config,contents})=>{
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
const handler=createSupportHandler({ai,model});
function send(res,status,data){res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data));}
const server=http.createServer(async(req,res)=>{
  if(req.method==="GET"&&(req.url==="/health"||req.url==="/"))return send(res,200,{status:"ok",mode:"isolated-test",model:"simulated",shopify:false,transactions:false});
  if(req.method!=="POST"||req.url!=="/test/support")return send(res,404,{status:"not_found"});
  try{
    let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>12000)return send(res,413,{status:"invalid_input"});}
    const body=JSON.parse(raw);let status=200;
    return await handler({body},{set:(k,v)=>res.setHeader(k,v),status(n){status=n;return this;},json(data){return send(res,status,data);}});
  }catch{return send(res,400,{status:"invalid_input"});}
});
server.listen(port,"::",()=>console.log("Vincent isolated test listening",port));
