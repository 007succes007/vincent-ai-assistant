import test from "node:test";
import assert from "node:assert/strict";
import {toCandidate,createReadOnlyCatalog,adviseReplacement,desiredSize,sizeMatches} from "./replacement-advisor.js";
const p={id:"gid://shopify/Product/1",title:"Chemise",productType:"CLASSIC LS SHIRT / CHEM. ML HABILLEE",status:"ACTIVE",onlineStoreUrl:"https://vincentdamerique.com/products/test",featuredMedia:{preview:{image:{url:"https://cdn.shopify.com/example.jpg"}}}};
const stock=n=>({quantities:[{name:"available",quantity:n}]});
const v={id:"gid://shopify/ProductVariant/2",title:"NOIR / L",price:"88.00",availableForSale:true,sellableOnlineQuantity:2,inventoryItem:{tracked:true,web:stock(0),warehouse:stock(2)}};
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
  const {query,variables}=JSON.parse(opts.body);calls.push({query,variables});
  let data=query.includes("QAReadOnlyScope")?{shop:{myshopifyDomain:"vincentdamerique.myshopify.com",currencyCode:"CAD"},currentAppInstallation:{accessScopes:["read_products","read_inventory","read_locations"].map(handle=>({handle}))}}:query.includes("QAReplacementCatalog")?{products:{nodes:[p]}}:query.includes("QAReplacementVariants")?{product:{...p,variants:{nodes:[v]}}}:{productVariant:{...v,product:p}};
  return {ok:true,json:async()=>({data})};
 }});
 let modelInput;
 const r=await adviseReplacement({body:{category:"shirt",message:"Je veux une taille L",sessionToken:"secret",order:{name:"private"}},catalog,model:"test",ai:{models:{generateContent:async input=>{modelInput=input;return {text:JSON.stringify({reply:"Voici une option.",picks:[0,999,0]})};}}}});
 assert.equal(r.products.length,1);assert.equal(r.products[0].variantId,v.id);assert.equal(r.engine,"gemini");
 assert.doesNotMatch(JSON.stringify(modelInput),/secret|private|gid:\/\/shopify|warehouse/);
 assert.ok(calls.every(c=>c.query.startsWith("query ")));
 assert.equal((await catalog.verify("shirt",v.id)).variantId,v.id);
 const rejected=await adviseReplacement({body:{category:"shirt",message:"code 123456"},catalog,ai:null});assert.equal(rejected.status,"private_input");
});
