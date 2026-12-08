// VDA Styling Engine v1.0 — pure functions, no API calls.
export const TYPES = Object.freeze({
 blazer:'BLAZER / VESTON', suitBlazer:'SUIT SEPARATE / VESTON ENSEMBLE', suitPant:'SUIT PANT / PANTALON ENSEMBLE', prom:'PROM SUIT (V/P) / HABIT DE GRADUATION (V/P)', casualShirt:'CASUAL LS SHIRT / CHEM ML DE VILLE', classicShirt:'CLASSIC LS SHIRT / CHEM. ML HABILLEE', slacks:'SLACKS / PANTALON STRETCH', dressPant:'DRESS PANT / PANTALONS', denim:'DENIM / JEANS', polo:'POLO SS SHIRT / POLO MC', sweater:'MOCK ZIP SWEATER / CHANDAIL MOCK ZIP', belt:'BELT / CEINTURE', tie:'TIE / CRAVATE', bowTie:'BOW TIE / NOEUD PAPILLON', pocket:'POCKET SQUARE / POCHETTE'
});
const norm = v => String(v ?? '').trim().toUpperCase().replace(/\s+/g,' ');
const aliases = {NOIR:'BLACK', BLANC:'WHITE', GRIS:'GREY', MARINE:'NAVY', 'BLEU MARINE':'NAVY', 'DARK NAVY':'DK NAVY', 'LIGHT GREY':'LT GREY', GRAY:'GREY', VIN:'WINE'};
export function exactColor(v) { const c=norm(v); return aliases[c] || c; }
export function variantColor(v) { return exactColor(v?.options?.find(o=>['COLOR','COLOUR','COULEUR'].includes(norm(o.name)))?.value); }
export function variantSize(v) { return norm(v?.options?.find(o=>['SIZE','TAILLE','GRANDEUR'].includes(norm(o.name)))?.value); }
export function availableVariants(product,size) {
 const wanted=norm(size);
 return (product?.variants || []).filter(v=>v.available===true && (!wanted || variantSize(v)===wanted));
}
export function matchSuit(blazer,pant,bv,pv) {
 if(blazer?.type!==TYPES.suitBlazer || pant?.type!==TYPES.suitPant) return false;
 if(!bv?.available || !pv?.available || !blazer.variants?.some(v=>v.id===bv.id && v.available && variantColor(v)===variantColor(bv)) || !pant.variants?.some(v=>v.id===pv.id && v.available && variantColor(v)===variantColor(pv))) return false;
 const a=norm(blazer.styling?.styleNumber), b=norm(pant.styling?.styleNumber);
 if(!/^[A-Z0-9]+V$/.test(a) || !/^[A-Z0-9]+P$/.test(b)) return false;
 const am=(blazer.styling?.matchingStyles || []).map(norm), bm=(pant.styling?.matchingStyles || []).map(norm);
 if((am.length && !am.includes(b)) || (bm.length && !bm.includes(a))) return false;
 if(a.slice(0,-1)!==b.slice(0,-1) && !(am.includes(b)&&bm.includes(a))) return false;
 const c=variantColor(bv), d=variantColor(pv);
 if(!c || c!==d) return false;
 const x=norm(blazer.styling?.pattern), y=norm(pant.styling?.pattern);
 return !(x && y && x!==y);
}
export function findSuitPairs(products,blazerSize,pantSize) {
 const result=[];
 for(const blazer of products.filter(p=>p.type===TYPES.suitBlazer))
 for(const pant of products.filter(p=>p.type===TYPES.suitPant))
 for(const bv of availableVariants(blazer,blazerSize))
 for(const pv of availableVariants(pant,pantSize))
 if(matchSuit(blazer,pant,bv,pv)) result.push({blazer,pant,blazerVariant:bv,pantVariant:pv});
 return result;
}
export const RECIPES=Object.freeze({
 officeParty:{blazer:[TYPES.blazer],shirt:[TYPES.casualShirt],pant:[TYPES.slacks,TYPES.dressPant],preferences:{shirt:'patterned',pant:'solid'},optional:[TYPES.belt]},
 wedding:{blazer:[TYPES.suitBlazer],shirt:[TYPES.classicShirt],pant:[TYPES.suitPant],matchingSuit:true,preferences:{shirt:'solid'},optional:[TYPES.tie,TYPES.pocket]},
 graduation:{suit:[TYPES.prom],shirt:[TYPES.classicShirt],optional:[TYPES.bowTie,TYPES.tie,TYPES.pocket]},
 date:{shirt:[TYPES.casualShirt],pant:[TYPES.slacks],optional:[TYPES.blazer]},
 work:{shirt:[TYPES.casualShirt],pant:[TYPES.slacks],optional:[TYPES.sweater]},
 weekend:{shirt:[TYPES.polo,TYPES.casualShirt],pant:[TYPES.denim,TYPES.slacks],optional:[TYPES.sweater]}
});
export function patternKind(product) {
 const p=norm(product?.styling?.pattern);
 if(['SOLID','UNI','PLAIN'].includes(p)) return 'solid';
 if(['STRIPED','PLAID','CHECKED','FLORAL','GEOMETRIC','PRINTED','PATTERNED','PAISLEY','POLKA DOT','HOUNDSTOOTH'].includes(p)) return 'patterned';
 return 'unknown';
}
