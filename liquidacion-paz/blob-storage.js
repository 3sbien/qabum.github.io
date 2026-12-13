/* Paz's Sale — Vercel Blob photo storage bridge. Public crops + private originals. */
(function(){
  const DATA_PREFIX='data:image/';
  const PRIVATE_PATH='/api/paz-photos?action=private&src=';


  function isDataImage(v){return typeof v==='string'&&v.startsWith(DATA_PREFIX)}
  function isBlobPublic(v){
    try{return new URL(String(v||''),location.origin).hostname.endsWith('.public.blob.vercel-storage.com')}catch{return false}
  }
  function isPrivateRef(v){return typeof v==='string'&&v.startsWith(PRIVATE_PATH)}

  async function photoApi(method,body){
    const r=await fetch('/api/paz-photos',{
      method,
      credentials:'same-origin',
      cache:'no-store',
      headers:{accept:'application/json','content-type':'application/json'},
      body:body==null?undefined:JSON.stringify(body),
    });
    const text=await r.text();let data=null;if(text){try{data=JSON.parse(text)}catch{data={raw:text}}}
    if(!r.ok)throw new Error(data?.error||`Error ${r.status}`);
    return data;
  }

  async function uploadDataImage(kind,itemId,index,dataUrl){
    const d=await photoApi('POST',{kind,itemId,index,dataUrl});
    if(!d?.url)throw new Error('No se recibió la URL de la foto.');
    return d.url;
  }

  async function migrateItemPhotos(item){
    if(!item||!item.id)return false;

    let changed=false;

    const photos=Array.isArray(item.photos)?[...item.photos]:[];
    for(let i=0;i<photos.length;i++){
      if(isDataImage(photos[i])){
        photos[i]=await uploadDataImage('public',item.id,i,photos[i]);
        changed=true;
      }
    }
    if(changed)item.photos=photos;

    const originals=Array.isArray(item.photoOriginals)?[...item.photoOriginals]:[];
    let originalsChanged=false;
    for(let i=0;i<originals.length;i++){
      if(isDataImage(originals[i])){
        originals[i]=await uploadDataImage('private',item.id,i,originals[i]);
        originalsChanged=true;
      }
    }
    if(originalsChanged){item.photoOriginals=originals;changed=true;}
    if(changed)item.photoStorage='vercel-blob-v1';
    return changed;
  }

  function blobRefs(item){
    const out=[];
    for(const v of item?.photos||[])if(isBlobPublic(v))out.push(v);
    for(const v of item?.photoOriginals||[])if(isPrivateRef(v))out.push(v);
    return out;
  }

  async function cleanupRemoved(before,after){
    if(!before)return;
    const keep=new Set(blobRefs(after));
    const removed=blobRefs(before).filter(v=>!keep.has(v));
    if(removed.length){
      try{await photoApi('DELETE',{urls:removed})}catch(e){console.warn('Blob cleanup pending',e)}
    }
  }

  window.PazSalePhotos={prepare:migrateItemPhotos,cleanup:cleanupRemoved};
})();