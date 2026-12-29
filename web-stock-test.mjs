import http from 'node:http';
const PORT = Number(process.env.PORT || 3000);
const domain = (process.env.SHOPIFY_STORE || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const token = process.env.SHOPIFY_STOREFRONT_TOKEN;
const allowedOrigins = new Set(['https://vincentdamerique.com','https://www.vincentdamerique.com','https://vincentdamerique.myshopify.com']);
const version = '2026-10';
const cache = new Map();
const quota = new Map();
let inflight = 0;
const query = `query WebStock($ids:[ID!]!, $country:CountryCode!) @inContext(country:$country) {
  nodes(ids:$ids) { ... on ProductVariant { id availableForSale currentlyNotInStock quantityAvailable } }
}`;
export function stockState(variant) {
  if (!variant || typeof variant.availableForSale !== 'boolean') return null;
  if (!variant.availableForSale) return false;
  if (typeof variant.quantityAvailable === 'number') return variant.quantityAvailable > 0 || variant.currentlyNotInStock === true;
  return null;
}
async function lookup(ids,country) {
  if (!['vincentdamerique.myshopify.com','vincentdamerique.com','www.vincentdamerique.com'].includes(domain) || !token) throw new Error('configuration');
  const now = Date.now();
  const unseen = ids.filter(id=>!cache.has(country+':'+id) || cache.get(country+':'+id).until<=now);
  if(unseen.length) {
    if(inflight>=8) throw new Error('busy');
    inflight++;
    try {
      const response = await fetch('https://'+domain+'/api/'+version+'/graphql.json',{
        method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Storefront-Access-Token':token},
        body:JSON.stringify({query,variables:{country,ids:unseen.map(id=>'gid://shopify/ProductVariant/'+id)}}),
        signal:AbortSignal.timeout(12000)
      });
      const json = await response.json();
      if(!response.ok) throw new Error('http_'+response.status);
      if(json.errors?.length) {
        const messages=json.errors.map(e=>String(e.message)).join(' ');
        throw new Error(/access denied|permission|scope/i.test(messages)?'inventory_scope':/doesn.t exist|cannot query|undefined field/i.test(messages)?'query_field':'graphql_error');
      }
      if(!Array.isArray(json.data?.nodes)) throw new Error('empty_response');
      json.data.nodes.forEach((node,i)=>{
        const id = unseen[i];
        const status = node && node.id === 'gid://shopify/ProductVariant/'+id ? stockState(node) : null;
        cache.set(country+':'+id,{status,until:Date.now()+15000});
      });
      if(cache.size>20000) for(const [k,v] of cache) if(v.until<Date.now() || cache.size>18000) cache.delete(k);
    } finally { inflight--; }
  }
  return Object.fromEntries(ids.map(id=>[id,cache.get(country+':'+id)?.status ?? null]));
}
function headers(req,res) {
  const origin = req.headers.origin;
  if(allowedOrigins.has(origin)) res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','application/json');
}
function send(res,status,data) { res.writeHead(status); res.end(JSON.stringify(data)); }
const server = http.createServer(async(req,res)=>{
  headers(req,res);
  const path = new URL(req.url,'http://localhost').pathname;
  if(req.method==='OPTIONS') return send(res,204,{});
  if(req.method==='GET' && path==='/health') return send(res,200,{service:'VDA Web Stock TEST',configured:Boolean(token && domain),version});
  if(req.method==='GET' && path==='/test-availability') {
    try {
      const ids=['40024497389632','40024497455168','40024497487936'];
      return send(res,200,{states:await lookup(ids,'CA'),checkedAt:new Date().toISOString()});
    } catch(error) { return send(res,502,{error:'availability temporarily unavailable', diagnostic:/^(configuration|http_\d+|inventory_scope|query_field|graphql_error|empty_response|busy)$/.test(error.message)?error.message:'network'}); }
  }
  if(req.method!=='POST'||path!=='/availability') return send(res,404,{error:'not found'});
  if(req.headers.origin && !allowedOrigins.has(req.headers.origin)) return send(res,403,{error:'origin'});
  const address = String(req.headers['x-real-ip']||req.socket.remoteAddress||'unknown');
  const now=Date.now(); for(const [k,v] of quota) if(v.until<=now) quota.delete(k);
  const q=quota.get(address)||{count:0,until:now+60000};
  if(++q.count>45) return send(res,429,{error:'rate limit'}); quota.set(address,q);
  let body='';
  try {
    for await(const chunk of req) { body+=chunk.toString(); if(body.length>24000) return send(res,413,{error:'too large'}); }
    const data=JSON.parse(body);
    if(!Array.isArray(data.ids)||data.ids.length<1||data.ids.length>200||!data.ids.every(id=>typeof id==='string'&&/^\d{8,20}$/.test(id))) return send(res,400,{error:'invalid IDs'});
    const country=String(data.country||'CA');
    if(!/^[A-Z]{2}$/.test(country)) return send(res,400,{error:'invalid country'});
    const states=await lookup([...new Set(data.ids)],country);
    return send(res,200,{states,checkedAt:new Date().toISOString()});
  } catch(error) { return send(res,502,{error:'availability temporarily unavailable'}); }
});
if(process.env.NODE_ENV!=='test') server.listen(PORT,'0.0.0.0');
