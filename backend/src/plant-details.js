import { ApiError, positiveId } from './catalog.js';
import { sellableProductSql } from './product-preparation.js';
export const detailKeys = ['presentation_id','maximum_height_cm','special_care','light_type','watering_advice','recommended_climate'];
export function detailFields(value) {
 const out={};
 for(const key of detailKeys) if(Object.hasOwn(value,key)) {
  const v=value[key];
  if(key==='presentation_id')out[key]=v===null?null:positiveId(v);
  else if(key==='maximum_height_cm') {if(v!==null&&(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>99999999.99||!/^\d+(?:\.\d{1,2})?$/.test(String(v))))throw new ApiError(400,'INVALID_INPUT');out[key]=v;}
  else {if(typeof v!=='string'||!v.isWellFormed()||[...v].length>(key==='light_type'||key==='recommended_climate'?160:2000)||/[\x00-\x08\x0b-\x1f\x7f]/.test(v))throw new ApiError(400,'INVALID_INPUT');out[key]=v.trim();}
 }
 return out;
}
export async function resolvePresentation(db,fields,context) {
 if(fields.presentation_id===null&&fields.presentation?.trim()){const r=await createPresentation(db,context,{label:fields.presentation});fields.presentation_id=r.item.id;}
 if(fields.presentation_id==null)return;
 const [[p]]=await db.execute('SELECT label FROM commercial_presentations WHERE id=? LOCK IN SHARE MODE',[fields.presentation_id]);
 if(!p)throw new ApiError(409,'REFERENCE_CONFLICT');
 fields.presentation=p.label;
}
export async function presentationOptions(db) {
 const [items]=await db.execute(`SELECT c.id,c.label,COUNT(p.id) AS uses_count FROM commercial_presentations c LEFT JOIN products p ON p.presentation_id=c.id GROUP BY c.id,c.label ORDER BY uses_count DESC,c.id LIMIT 1000`);
 return {schema_version:1,items:items.map(p=>({...p,uses_count:Number(p.uses_count)}))};
}
export async function createPresentation(db,context,value) {
 if(!value||Object.keys(value).join(',')!=='label'||typeof value.label!=='string')throw new ApiError(400,'INVALID_INPUT');
 let label=value.label.trim().replace(/\s+/g,' ');
 if(/^[BM][0-9]+$/i.test(label))label=(label[0].toUpperCase()==='B'?'Bolsa ':'Maceta ')+label.toUpperCase();
 if(!label||[...label].length>120||/[\x00-\x1f\x7f]/.test(label))throw new ApiError(400,'INVALID_INPUT');
 await db.execute('INSERT IGNORE INTO commercial_presentations(label,created_by) VALUES(?,?)',[label,context.user.id]);
 const [[item]]=await db.execute('SELECT id,label FROM commercial_presentations WHERE label=?',[label]);
 return {schema_version:1,item};
}
export async function plantDetails(db,params,internal=false) {
 if([...params.keys()].some(k=>k!=='ids'||params.getAll(k).length!==1)||!params.has('ids'))throw new ApiError(400,'INVALID_INPUT');
 const ids=params.get('ids').split(',').map(positiveId);
 if(ids.length>100||new Set(ids).size!==ids.length)throw new ApiError(400,'INVALID_INPUT');
 const [items]=await db.execute(`SELECT p.id,p.presentation_id,c.label AS presentation,p.maximum_height_cm,p.special_care,p.light_type,p.watering_advice,p.recommended_climate,
 CASE WHEN EXISTS(SELECT 1 FROM branches b WHERE b.is_active=1 AND b.inventory_enabled=0 AND ${sellableProductSql('b.id')}) THEN 'UNKNOWN'
 WHEN EXISTS(SELECT 1 FROM branches b JOIN inventory i ON i.branch_id=b.id AND i.product_id=p.id WHERE b.is_active=1 AND b.inventory_enabled=1 AND i.quantity>0 AND ${sellableProductSql('b.id')}) THEN 'AVAILABLE_IN_BRANCH'
 ELSE 'UNAVAILABLE' END AS availability
 FROM products p LEFT JOIN commercial_presentations c ON c.id=p.presentation_id WHERE p.id IN (${ids.map(()=>'?').join(',')}) ${internal?'':`AND p.is_active=1 AND EXISTS(SELECT 1 FROM categories cat WHERE cat.id=p.category_id AND cat.is_active=1) AND ${sellableProductSql()}`} ORDER BY p.id`,ids);
 return {schema_version:1,items:items.map(p=>({...p,maximum_height_cm:p.maximum_height_cm===null?null:Number(p.maximum_height_cm)}))};
}
