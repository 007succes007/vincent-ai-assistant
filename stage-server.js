// Isolated Railway test service. Never import server.js or Shopify integrations.
import http from "node:http";
import {createSupportHandler} from "./customer-support.js";

const port=Number(process.env.PORT)||8080;
const model="fixture-v1";
const ai={models:{generateContent:async({config})=>{
  const en=config.systemInstruction.includes("Langue : EN");
  return {text:en?"TEST — Simulated advisor: use the exchange options to choose an available size. Your current selections remain in Customer Care.":"TEST — Conseiller simulé : choisissez une taille disponible dans les options d’échange. Vos sélections demeurent dans Customer Care."};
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
