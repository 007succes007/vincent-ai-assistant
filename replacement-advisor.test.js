import test from "node:test";
import assert from "node:assert/strict";
import {toCandidate,createReadOnlyCatalog,adviseReplacement,desiredSize,sizeMatches} from "./replacement-advisor.js";
const p={id:"gid://shopify/Product/1",title:"Chemise",handle:"test",productType:"CLASSIC LS SHIRT / CHEM. ML HABILLEE",status:"ACTIVE",onlineStoreUrl:"https://vincentdamerique.com/products/test",featuredMedia:{preview:{image:{url:"https://cdn.shopify.com/example.jpg"}}}};
const stock=n=>({quantities:[{name:"available",quantity:n}]});
const v={id:"gid://shopify/ProductVariant/2",title:"NOIR / L",sku:"00100000001",price:"88.00",availableForSale:true,sellableOnlineQuantity:2,inventoryItem:{tracked:true,web:stock(0),warehouse:stock(2)}};
test("uses only tracked stock at verified locations and safe image",()=>{
 assert.equal(toCandidate(p,v,"shirt").stock,"verified");
 assert.equal(toCandidate(p,{...v,inventoryItem:{tracked:true,web:stock(0),warehouse:stock(0)}},"shirt"),null);
 assert.equal(toCandidate(p,{...v,sellableOnlineQuantity:0},"shirt"),null);
 assert.equal(toCandidate({...p,status:"DRAFT"},v,"shirt"),null);
 assert.equal(toCandidate({...p,featuredMedia:{preview:{image:{url:"https://other.example/evil.jpg"}}}},v,"shirt"),null);
 assert.equal(desiredSize("chemise taille G"),"L");assert.ok(sizeMatches("NOIR / L/G","L"));assert.equal(sizeMatches("NOIR / M/M","L"),false);
});
test("scope preflight rejects write or order access and refuses all other stores",async()=>{
 let calls=0;
 const catalog=createReadOnlyCatalog({env:{VINCENT_TEST_SHOPIFY_TOKEN:"test"},fetchImpl:async()=>{calls++;return {ok:true,json:async()=>({data:{shop:{myshopifyDomain:"vincentdamerique.myshopify.com",currencyCode:"CAD"},currentAppInstallation:{accessScopes:["read_products","read_inventory","read_locations","write_products"].map(handle=>({handle}))}}})};}});
 await assert.rejects(()=>catalog.search("shirt","taille L"),/scope_rejected/);assert.equal(calls,1);
});
test("only fixed reads; model cannot invent products or access order",async()=>{
 const calls=[];
 const catalog=createReadOnlyCatalog({env:{VINCENT_TEST_SHOPIFY_TOKEN:"test"},fetchImpl:async(url,opts)=>{
  if(opts.method==="GET"){
   assert.equal(url,"https://vincentdamerique.com/products/test.js");assert.equal(opts.headers["X-Shopify-Access-Token"],undefined);
   return {ok:true,json:async()=>({id:1,handle:"test",variants:[{id:2,title:"NOIR / L",sku:v.sku,available:true}],images:["https://cdn.shopify.com/example.jpg"]})};
  }
  const {query,variables}=JSON.parse(opts.body);calls.push({query,variables});
  let data=query.includes("QAReadOnlyScope")?{shop:{myshopifyDomain:"vincentdamerique.myshopify.com",currencyCode:"CAD"},currentAppInstallation:{accessScopes:["read_products","read_inventory","read_locations"].map(handle=>({handle}))}}:query.includes("QAReplacementCatalog")?{products:{nodes:[p]}}:query.includes("QAReplacementVariants")?{product:{...p,variants:{nodes:[v]}}}:{productVariant:{...v,product:p}};
  return {ok:true,json:async()=>({data})};
 }});
 let modelInput;
 const r=await adviseReplacement({body:{category:"shirt",message:"Je veux une taille L",sessionToken:"secret",order:{name:"private"}},catalog,model:"test",ai:{models:{generateContent:async input=>{modelInput=input;return {text:JSON.stringify({reply:"Voici une option.",picks:[0,999,0]})};}}}});
 assert.equal(r.products.length,1);assert.equal(r.products[0].variantId,v.id);assert.equal(r.products[0].sku,v.sku);assert.equal(r.products[0].storefrontVerified,true);assert.equal(r.engine,"gemini");
 assert.doesNotMatch(JSON.stringify(modelInput),/secret|private|gid:\/\/shopify|warehouse/);
 assert.ok(calls.every(c=>c.query.startsWith("query ")));
 assert.equal((await catalog.verify("shirt",v.id)).variantId,v.id);
 const rejected=await adviseReplacement({body:{category:"shirt",message:"code 123456"},catalog,ai:null});assert.equal(rejected.status,"private_input");
});

test("rejects unavailable, unrelated and mismatched public storefront products",async()=>{
 let publicData={id:1,handle:"test",variants:[{id:2,title:"NOIR / L",sku:v.sku,available:true}],images:["https://cdn.shopify.com/example.jpg"]};
 const cat=createReadOnlyCatalog({env:{VINCENT_TEST_SHOPIFY_TOKEN:"test"},fetchImpl:async(url,opts)=>{
  if(opts.method==="GET")return {ok:true,json:async()=>publicData};
  const {query}=JSON.parse(opts.body);
  return {ok:true,json:async()=>({data:query.includes("QAReadOnlyScope")?{shop:{myshopifyDomain:"vincentdamerique.myshopify.com",currencyCode:"CAD"},currentAppInstallation:{accessScopes:["read_products","read_inventory","read_locations"].map(handle=>({handle}))}}:{productVariant:{...v,product:p}}})};
 }});
 assert.equal((await cat.verify("shirt",v.id)).storefrontVerified,true);
 const good=publicData;
 for(const invalid of [{...good,id:999},{...good,variants:[{...good.variants[0],available:false}]},{...good,variants:[{...good.variants[0],sku:"WRONG"}]},{...good,images:["https://cdn.shopify.com/wrong.jpg"]},{...good,variants:[...good.variants,{id:3,title:"BLEU / L"}]}]){
  publicData=invalid;assert.equal(await cat.verify("shirt",v.id),null);
 }
});
test("rejects invented model prose and invalid IDs, wrong size and colour",async()=>{
 const c={...toCandidate(p,v,"shirt"),storefrontVerified:true};
 const cat={configured:true,search:async()=>[c],verify:async()=>c};
 const ai={models:{generateContent:async()=>({text:JSON.stringify({reply:"Modèle inventé 999 disponible",picks:[0,999]})})}};
 const body={category:"shirt",language:"FR",message:"Taille L. Couleur souhaitée : Noir."};
 const good=await adviseReplacement({body,catalog:cat,ai,model:"test"});
 assert.equal(good.products.length,1);assert.doesNotMatch(good.reply,/inventé|999/);
 for(const message of ["Taille M. Couleur souhaitée : Noir.","Taille L. Couleur souhaitée : Marine."]){
  const r=await adviseReplacement({body:{...body,message},catalog:cat,ai,model:"test"});assert.equal(r.products.length,0);
 }
});
test("verified chips restrict size to exact product colour and colour to exact family and size",async()=>{
 const origin={...p,handle:"mens-shirt-b11111-black",onlineStoreUrl:"https://vincentdamerique.com/products/mens-shirt-b11111-black",tags:["BASIC"]};
 const white={...origin,id:"gid://shopify/Product/4",handle:"mens-shirt-b11111-white",onlineStoreUrl:"https://vincentdamerique.com/products/mens-shirt-b11111-white"};
 const unrelated={...white,id:"gid://shopify/Product/5",handle:"mens-shirt-b11110-white",onlineStoreUrl:"https://vincentdamerique.com/products/mens-shirt-b11110-white"};
 const mk=(id,color,size,n=2)=>({...v,id:"gid://shopify/ProductVariant/"+id,title:color+" / "+size,sku:"SKU"+id,selectedOptions:[{name:"COLOR",value:color},{name:"SIZE",value:size}],sellableOnlineQuantity:n});
 const records=[{...origin,variants:{nodes:[mk(1,"BLACK","16"),mk(2,"BLACK","16.5"),mk(3,"BLACK","17",0)]}},{...white,variants:{nodes:[mk(4,"WHITE","16"),mk(5,"WHITE","17")]}},{...unrelated,variants:{nodes:[mk(6,"WHITE","16"),mk(7,"WHITE","15.5")]}}];
 const catalog=createReadOnlyCatalog({env:{VINCENT_TEST_SHOPIFY_TOKEN:"qa"},fetchImpl:async(url,opts)=>{
  let data;
  if(opts.method==="GET"){
   const x=records.find(p=>url.endsWith(p.handle+".js"));
   return {ok:true,json:async()=>({id:x.id.split("/").at(-1),handle:x.handle,images:["https://cdn.shopify.com/example.jpg"],variants:x.variants.nodes.map(v=>({id:v.id.split("/").at(-1),title:v.title,sku:v.sku,available:v.sellableOnlineQuantity>0}))})};
  }
  const {query,variables}=JSON.parse(opts.body);
  if(query.includes("QAReadOnlyScope"))data={shop:{myshopifyDomain:"vincentdamerique.myshopify.com",currencyCode:"CAD"},currentAppInstallation:{accessScopes:["read_products","read_inventory","read_locations"].map(handle=>({handle}))}};
  else if(query.includes("QAReplacementVerify")){const x=records.find(p=>p.variants.nodes.some(v=>v.id===variables.id));data={productVariant:{...x.variants.nodes.find(v=>v.id===variables.id),product:x}};}
  else if(query.includes("QAReplacementCatalog"))data={products:{nodes:records}};
  else data={product:records.find(p=>p.id===variables.id)};
  return {ok:true,json:async()=>({data})};
 }});
 const size=await catalog.options("shirt","gid://shopify/ProductVariant/1","size");
 assert.deepEqual(size.products.map(p=>p.size),["16.5"]);assert.equal(size.products[0].color,"BLACK");
 const color=await catalog.options("shirt","gid://shopify/ProductVariant/1","color");
 assert.deepEqual(color.products.map(p=>[p.color,p.size,p.modelCode]),[["WHITE","16","b11111"]]);
 const model=await catalog.options("shirt","gid://shopify/ProductVariant/1","model","basic");
 assert.ok(model.products.some(p=>p.size==="15.5"));assert.ok(model.products.every(p=>p.storefrontVerified));
 const suggested=await catalog.options("shirt","gid://shopify/ProductVariant/1","model","suggested");
 assert.deepEqual(suggested.products.map(p=>[p.variantId,p.size,p.modelCode]),[["gid://shopify/ProductVariant/6","16","b11110"]]);
 assert.equal(suggested.targetSize,"16");
 const alternate=await catalog.options("shirt","gid://shopify/ProductVariant/1","model","suggested","15.5");
 assert.deepEqual(alternate.products.map(p=>p.size),["15.5"]);
});

test("Vincent suggests distinct verified alternative models in the current size, with no private order context",async()=>{
 const originId="gid://shopify/ProductVariant/2";
 const mk=(n,code,size="L",extra={})=>({...toCandidate({...p,id:"gid://shopify/Product/"+n},{...v,id:"gid://shopify/ProductVariant/"+n,title:"NOIR / "+size,sku:"SKU"+n},"shirt"),modelCode:code,size,color:"BLACK",storefrontVerified:true,...extra});
 const candidates=[mk(2,"old"),mk(3,"old"),mk(4,"new"),mk(5,"new"),mk(6,"newer"),mk(7,"wrong","M"),mk(8,"unverified","L",{storefrontVerified:false}),mk(9,"soldout")];
 let modelInput,optionsArgs;
 const catalog={configured:true,options:async(...args)=>{optionsArgs=args;return {status:"ok",stock:"verified",targetSize:"L",current:{modelCode:"old"},original:{title:"Chemise d’origine",variant:"NOIR / L",price:88},products:candidates};},verify:async(_category,id)=>id.endsWith("/9")?null:candidates.find(c=>c.variantId===id),search:async()=>{throw Error("must use contextual options");}};
 const ai={models:{generateContent:async req=>{modelInput=req;return {text:JSON.stringify({reply:"Modèle imaginaire",picks:[0,1,2,999,0]})};}}};
 const result=await adviseReplacement({body:{category:"shirt",language:"FR",message:"Proposez-moi un autre modèle dans ma taille.",mode:"model",originVariantId:originId,sessionToken:"SECRET",order:"PRIVATE"},catalog,ai,model:"test"});
 assert.deepEqual(optionsArgs,["shirt",originId,"model","suggested",null]);
 assert.equal(result.mode,"model");assert.equal(result.engine,"gemini");
 assert.deepEqual(result.products.map(c=>c.variantId),["gid://shopify/ProductVariant/4","gid://shopify/ProductVariant/6"]);
 assert.doesNotMatch(JSON.stringify(modelInput),/SECRET|PRIVATE|gid:\/\/shopify/);
 assert.doesNotMatch(result.reply,/imaginaire/);
 assert.match(result.reply,/autres modèles/);
});
