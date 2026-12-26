// TEST only. Accept categorical facts; no free-text email, names, addresses or identifiers.
const TOPICS=["tracking","exchange","refund","return","product","order","billing","promotion","store","quality","complaint","privacy","other","unknown"];
const SIGNALS=["missing_item","late","damaged","size","colour","agreement","cancel","change_address","unavailable"];
const FIN=["PAID","AUTHORIZED","PENDING","PARTIALLY_PAID","PARTIALLY_REFUNDED","REFUNDED","VOIDED","EXPIRED","UNKNOWN"];
const FUL=["UNFULFILLED","PARTIALLY_FULFILLED","FULFILLED","FULFILLMENT_NOT_REQUIRED","ON_HOLD","SCHEDULED","IN_PROGRESS","UNKNOWN"];
const RET=["NO_RETURN","RETURN_REQUESTED","IN_PROGRESS","RETURNED","CLOSED","OPEN","CANCELED","DECLINED","UNKNOWN"];
const SHIP=["SUCCESS","IN_TRANSIT","DELIVERED","CONFIRMED","OUT_FOR_DELIVERY","ATTEMPTED_DELIVERY","FAILURE","LABEL_PRINTED","LABEL_PURCHASED","PICKED_UP","READY_FOR_PICKUP","CANCELLED","UNKNOWN"];
const exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const list=(v,choices,n)=>Array.isArray(v)&&v.length<=n&&v.every(x=>choices.includes(x));
const qty=v=>v===null||Number.isInteger(v)&&v>=0&&v<=1000;
export function validSacInput(b){
 if(!exact(b,["lang","topics","signals","sizes","colors","order"])||!["fr","en"].includes(b.lang)||!list(b.topics,TOPICS,14)||!b.topics.length||b.topics.some(x=>["privacy","complaint","billing"].includes(x))||!list(b.signals,SIGNALS,9)||!Array.isArray(b.sizes)||b.sizes.length>4||!b.sizes.every(i=>typeof i==="string"&&/^(?:XXXL|XXL|XL|XS|S|M|L|[2-5]\d)$/.test(i))||!list(b.colors,["navy","black","white","brown","blue","grey","red","green","beige"],4))return false;
 const o=b.order;if(o===null)return true;
 return exact(o,["channel","cancelled","financial","fulfillment","returnStatus","partial","items","shipments"])&&["web","shop","pos","draft","other","UNKNOWN"].includes(o.channel)&&typeof o.cancelled==="boolean"&&typeof o.partial==="boolean"&&FIN.includes(o.financial)&&FUL.includes(o.fulfillment)&&RET.includes(o.returnStatus)&&list(o.shipments,SHIP,8)&&Array.isArray(o.items)&&o.items.length<=12&&o.items.every(i=>exact(i,["category","ordered","current","remaining"])&&["tie","shirt","knitwear","pants","outerwear","suit","accessory","other"].includes(i.category)&&[i.ordered,i.current,i.remaining].every(qty));
}
const SYSTEM="Tu es Vincent AI, assistant interne SAC de Vincent d’Amérique. Tu reçois des catégories de demande observées dans un courriel client et des faits Shopify vérifiés en lecture seule, sans texte original ni identité. Rédige un brouillon humain, poli, bref dans la langue demandée, et une recommandation interne concrète. Ne prétends pas avoir confirmé la disponibilité physique, effectué une opération, envoyé un courriel, remboursé ou réservé. N’invente aucun montant, délai, politique, numéro, tracking, prix ou caractéristique. Un statut Shopify n’est pas une confirmation transporteur actuelle. Un dossier incomplet ou une commande absente impose une vérification; une demande d’accord ambiguë exige de confirmer le choix. Les tailles et couleurs sont seulement des mentions détectées; ne présume jamais laquelle est demandée sans validation. Une vente boutique est consultative, aucune opération de remboursement SAC. Priorise le flux existant retour/échange/remplacement, vérification du suivi, ou réponse générale. Ne promets jamais une action irréversible, une compensation ou un délai. Ne demande ni coordonnées ni paiement. Sortie JSON seulement avec deux champs texte: draft (brouillon client), recommendation (instruction au SAC).";
export async function analyseSac({body,ai,model}){
 if(!validSacInput(body))return {status:"invalid_input"};
 if(!ai)return {status:"unavailable"};
 try{
  const result=await ai.models.generateContent({model,contents:[{role:"user",parts:[{text:JSON.stringify(body)}]}],config:{systemInstruction:SYSTEM,maxOutputTokens:1000,responseMimeType:"application/json"}});
  const r=JSON.parse(result.text);if(!exact(r,["draft","recommendation"])||typeof r.draft!=="string"||!r.draft.trim()||r.draft.length>3000||typeof r.recommendation!=="string"||!r.recommendation.trim()||r.recommendation.length>1200)return {status:"unavailable"};
  return {status:"ok",engine:"gemini",draft:r.draft.trim(),recommendation:r.recommendation.trim()};
 }catch{return {status:"unavailable"}}
}
