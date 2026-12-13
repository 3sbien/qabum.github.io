/* Paz's Sale — universal first-party auth + server-side Neon sync */
(function(){
  const DIRTY_KEY='qabum_paz_server_dirty_v1';
  const DELETES_KEY='qabum_paz_server_deletes_v1';
  const LAST_SYNC_KEY='qabum_paz_server_last_sync_v1';
  const LAST_TEAM_KEY='qabum_paz_server_last_team_v1';
  const CATALOG_URL=location.hostname==='pazventa.qabum.com'?'/catalogo/':'./catalogo/';

  let cloudUser=null;
  let teamMember=null;
  let cloudReady=false;
  let syncing=false;
  let wrapped=false;
  let dirty=localStorage.getItem(DIRTY_KEY)==='1';
  let localGetAll=null,localPut=null,localDelete=null,localClear=null;
  let localGetSettings=null,localSaveSettings=null;

  const markDirty=()=>{dirty=true;localStorage.setItem(DIRTY_KEY,'1');setCloudState('pending','Pendiente');};
  const clearDirty=()=>{dirty=false;localStorage.removeItem(DIRTY_KEY);};
  const getDeleteQueue=()=>{try{return JSON.parse(localStorage.getItem(DELETES_KEY)||'[]')}catch{return []}};
  const setDeleteQueue=(arr)=>localStorage.setItem(DELETES_KEY,JSON.stringify([...new Set(arr)]));
  const addDelete=(id)=>setDeleteQueue([...getDeleteQueue(),id]);

  async function api(path,options={}){
    const headers={accept:'application/json',...(options.headers||{})};
    if(options.body!=null&&!headers['content-type'])headers['content-type']='application/json';
    const r=await fetch(`/api/paz/${path}`,{
      method:options.method||'GET',
      credentials:'same-origin',
      cache:'no-store',
      headers,
      body:options.body==null?undefined:(typeof options.body==='string'?options.body:JSON.stringify(options.body)),
    });
    let data=null;const text=await r.text();if(text){try{data=JSON.parse(text)}catch{data={raw:text}}}
    if(!r.ok){
      const e=new Error(data?.message||data?.error||`Error ${r.status}`);e.status=r.status;e.data=data;
      if(r.status===401){cloudUser=null;teamMember=null;renderCloudSession();setCloudState('offline','Sesión vencida');}
      throw e;
    }
    return data;
  }

  function installHeaderStatus(){
    const top=document.querySelector('.topbar');
    if(!top||document.getElementById('cloudHeaderStatus'))return;
    const el=document.createElement('div');el.id='cloudHeaderStatus';el.className='cloud-header-status waiting';
    el.innerHTML='<span class="cloud-dot"></span><span id="cloudHeaderText">Conectando</span>';
    const brand=top.querySelector('.brand-link');if(brand)top.insertBefore(el,brand);else top.appendChild(el);
  }

  function installCloudUi(){
    const settings=document.getElementById('settings');
    if(!settings||document.getElementById('cloudCard'))return;
    const card=document.createElement('div');card.id='cloudCard';card.className='cloud-card';
    const returnTo=`${location.pathname}${location.search}`.replace(/([?&])auth=[^&]*/,'$1').replace(/[?&]$/,'')||'/liquidacion-paz/';
    card.innerHTML=`
      <h3>Cuenta y catálogo en vivo</h3>
      <p>Un solo acceso para iPhone, iPad y computador. La sesión y los datos privados se procesan en el servidor de Qabum.</p>
      <div id="cloudStatus" class="cloud-status waiting"><span>Estado</span><strong>Conectando…</strong></div>
      <div id="cloudGuest">
        <form id="cloudLoginForm" method="post" action="/api/paz/login">
          <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}">
          <div class="cloud-grid">
            <div class="field cloud-full"><label for="cloudName">Nombre <small>(solo al crear cuenta)</small></label><input id="cloudName" name="name" maxlength="80" autocomplete="name" placeholder="Nombre"></div>
            <div class="field"><label for="cloudEmail">Email</label><input id="cloudEmail" name="email" type="email" autocomplete="email" required placeholder="correo@ejemplo.com"></div>
            <div class="field"><label for="cloudPassword">Contraseña</label><input id="cloudPassword" name="password" type="password" minlength="8" autocomplete="current-password" required placeholder="Mínimo 8 caracteres"></div>
          </div>
          <div class="cloud-actions"><button type="submit" class="btn dark">Entrar</button><button type="submit" formaction="/api/paz/signup" class="btn ghost">Crear cuenta</button></div>
        </form>
      </div>
      <div id="cloudLogged" class="cloud-hidden">
        <p>Sesión: <strong id="cloudUserLabel"></strong> <span id="cloudRole" class="cloud-role"></span></p>
        <div id="cloudAccessNote" class="cloud-access-note"></div>
        <div class="cloud-actions"><button type="button" id="cloudSync" class="btn dark">Sincronizar ahora</button><a id="cloudCatalogLink" class="btn ghost" href="${CATALOG_URL}" target="_blank" rel="noopener">Abrir catálogo en vivo</a><button type="button" id="cloudSignOut" class="btn ghost">Salir</button></div>
      </div>
      <div id="cloudError" class="cloud-error"></div>
      <p class="cloud-note">Los datos internos —precios mínimo/máximo/venta rápida, compradores, ventas, pagos, saldos y fotos originales— solo están disponibles para propietarios y administradores autenticados.</p>`;
    settings.appendChild(card);
    document.getElementById('cloudSync').addEventListener('click',()=>syncAll(true));
    document.getElementById('cloudSignOut').addEventListener('click',cloudLogout);
    showAuthQueryMessage();
  }

  function escapeHtml(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function setCloudError(text=''){const el=document.getElementById('cloudError');if(el)el.textContent=text;}
  function setCloudState(kind,text){
    const notice=document.getElementById('syncNotice');
    notice.hidden=kind==='synced';
    notice.textContent=!teamMember&&cloudReady?'Sin acceso activo. En Ajustes, exporta un respaldo si tienes artículos locales y luego inicia sesión.':kind==='error'||kind==='pending'?'Sincronización pendiente. Revisa tu conexión y usa Ajustes → Sincronizar ahora.':text;
    const box=document.getElementById('cloudStatus');if(box){box.className=`cloud-status ${kind}`;box.innerHTML=`<span>Estado</span><strong>${escapeHtml(text)}</strong>`;}
    const head=document.getElementById('cloudHeaderStatus');if(head){head.className=`cloud-header-status ${kind}`;const t=document.getElementById('cloudHeaderText');if(t)t.textContent=text;}
  }

  function showAuthQueryMessage(){
    const u=new URL(location.href),code=u.searchParams.get('auth');if(!code)return;
    const messages={invalid:'No se pudo iniciar sesión. Revisa email y contraseña.',created:'Cuenta creada. Si es una cuenta nueva, falta habilitarla en el equipo.',exists:'Ese email ya tiene una cuenta. Usa Entrar.',signup:'No se pudo crear la cuenta.'};
    if(code!=='ok')setCloudError(messages[code]||'No se pudo completar el acceso.');
    u.searchParams.delete('auth');history.replaceState(null,'',u.pathname+(u.searchParams.size?`?${u.searchParams}`:'')+u.hash);
  }

  async function refreshSession(){
    try{
      const s=await api('session');
      cloudUser=s?.authenticated?s.user:null;teamMember=s?.member||null;
      if(teamMember)localStorage.setItem(LAST_TEAM_KEY,JSON.stringify(teamMember));
    }catch(e){console.warn('Session refresh failed',e);cloudUser=null;teamMember=null;}
    renderCloudSession();return cloudUser;
  }

  function renderCloudSession(){
    const guest=document.getElementById('cloudGuest'),logged=document.getElementById('cloudLogged');if(!guest||!logged)return;
    if(cloudUser){
      guest.classList.add('cloud-hidden');logged.classList.remove('cloud-hidden');
      document.getElementById('cloudUserLabel').textContent=cloudUser.email||cloudUser.name||'Cuenta activa';
      const role=document.getElementById('cloudRole');role.textContent=teamMember?(teamMember.role==='OWNER'?'Propietaria':'Administrador'):'Sin acceso';
      const note=document.getElementById('cloudAccessNote'),sync=document.getElementById('cloudSync'),cat=document.getElementById('cloudCatalogLink');
      if(teamMember){note.textContent='';sync.disabled=false;cat.classList.remove('cloud-hidden');setCloudState('waiting','Verificando inventario');}
      else{note.textContent='La cuenta está creada pero todavía no ha sido habilitada como administradora de Paz\'s Sale.';sync.disabled=true;cat.classList.add('cloud-hidden');setCloudState('pending','Pendiente autorización');}
    }else{
      guest.classList.remove('cloud-hidden');logged.classList.add('cloud-hidden');setCloudState(cloudReady?'offline':'waiting',cloudReady?'Sin sesión':'Conectando');
    }
  }

  async function cloudLogout(){
    setCloudError('');
    try{await api('logout',{method:'POST',body:{}});}catch(e){console.warn(e);}
    cloudUser=null;teamMember=null;renderCloudSession();
    document.getElementById('recovery').hidden=true;if(typeof refresh==='function')await refresh();
  }

  async function fetchRemoteRows(){
    const rows=[], seen=new Set();
    let cursor='';
    do {
      const page=await api('items?page=1&after='+encodeURIComponent(cursor));
      if(!Array.isArray(page?.items)) throw Error('Inventario incompleto');
      for(const row of page.items){
        if(!row?.payload?.id || seen.has(row.id)) throw Error('Reintenta la sincronización');
        seen.add(row.id);
        rows.push(row);
      }
      cursor=page.next;
      if(cursor && cursor!==page.items.at(-1)?.id) throw Error('Página inválida');
    } while(cursor);
    return rows;
  }
  async function saveRemoteItem(item){const result=await api('items',{method:'PUT',body:{item}});if(!result?.ok)throw Error('Guardado sin confirmar');return result;}
  async function deleteRemoteItem(id){return api(`items?id=${encodeURIComponent(id)}`,{method:'DELETE'});}
  async function deleteAllRemote(){return api('items?all=1',{method:'DELETE'});}
  async function fetchRemoteSettings(){const d=await api('settings');return d?.settings||null;}
  async function saveRemoteSettings(){return api('settings',{method:'PUT',body:{settings:localGetSettings()}});}

  const pendingKey='qabum_paz_pending_item_ids_v2';
  const previousIds='paz_confirmed_ids_v3';
  const readList=key=>JSON.parse(localStorage.getItem(key)||'[]');
  let serial=Promise.resolve();
  function queue(fn){const next=serial.then(fn,fn);serial=next.catch(()=>{});return next}
  function writeBatch(changes,removed=[]){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite'),s=tx.objectStore(STORE);
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('Almacenamiento no disponible'));
      for(const id of removed)s.delete(id);
      for(const row of changes)s.put(row);
    });
  }
  let recoveryIds=new Set();
  function showRecovery(rows){
    recoveryIds=new Set(rows.map(r=>r.id));
    const box=document.getElementById('recovery');box.replaceChildren();box.hidden=!rows.length;
    if(!rows.length)return;
    box.append('Solo en este dispositivo. Revisa antes de publicar:');
    for(const row of rows){
      const line=document.createElement('p'),btn=document.createElement('button');
      btn.type='button';btn.className='btn ghost';btn.textContent='Recuperar y publicar';
      line.append(document.createTextNode(row.title+' · '+(row.photos||[]).length+' foto(s) '),btn);
      btn.onclick=async()=>{
        if(!teamMember||!confirm('¿Publicar “'+row.title+'” en el catálogo compartido?'))return;
        btn.disabled=true;
        try{await dbPut({...row,updatedAt:new Date().toISOString()});await refresh()}
        catch(e){alert('No se pudo recuperar. Conserva el respaldo.')}
        finally{btn.disabled=false}
      };
      box.append(line);
    }
  }
  async function upload(row){
    const copy=structuredClone(row);delete copy._pendingOwner;
    await window.PazSalePhotos.prepare(copy);
    await saveRemoteItem(copy);
    await writeBatch([copy]);
    return copy;
  }
  async function reconcile(showMessage=false){
    if(!teamMember?.owner_user_id||!cloudUser)return false;
    syncing=true;setCloudError('');setCloudState('waiting','Sincronizando');
    try{
      const remote=new Map((await fetchRemoteRows()).map(r=>[r.payload.id,r.payload]));
      const local=await localGetAll(),legacy=new Set(readList(pendingKey)),known=new Set(readList(previousIds));

      const recovery=[],changes=[],removed=[],blocked=new Set();
      let failed=false;
      for(const row of local){
        const other=remote.get(row.id);
        if(row._pendingOwner){
          if(row._pendingOwner!==teamMember.owner_user_id){blocked.add(row.id);failed=true;continue}
          if(other&&Date.parse(other.updatedAt)>Date.parse(row.updatedAt)){
            blocked.add(row.id);failed=true;setCloudError('Hay una versión más reciente. Exporta un respaldo antes de editar.');continue;
          }
          try{remote.set(row.id,await upload(row))}
          catch(err){failed=true;blocked.add(row.id);setCloudError(err.message)}
        }else if(!other){
          if(legacy.has(row.id)||!known.has(row.id))recovery.push(row);
          else if(known.has(row.id))removed.push(row.id);
        }else if(legacy.has(row.id)&&Date.parse(row.updatedAt)>Date.parse(other.updatedAt)){
          blocked.add(row.id);failed=true;setCloudError('Edición local pendiente. Revisa la ficha y vuelve a guardar.');
        }
      }
      const old=new Map(local.map(x=>[x.id,x]));
      for(const [id,row] of remote)if(!blocked.has(id)&&JSON.stringify(old.get(id))!==JSON.stringify(row))changes.push(row);
      if(changes.length||removed.length)await writeBatch(changes,removed);
      localStorage.setItem(previousIds,JSON.stringify([...remote.keys()]));
      localStorage.setItem(pendingKey,JSON.stringify([...new Set([...recovery.map(r=>r.id),...[...blocked].filter(id=>legacy.has(id))])]));
      showRecovery(recovery);
      const visible=[...remote.values()].filter(r=>!blocked.has(r.id)).concat(local.filter(r=>blocked.has(r.id)));
      items=visible.sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
      renderDashboard();renderInventory();renderSales();renderCatalog();
      if(!document.querySelector('#settings.active')||showMessage){
        const settings=await fetchRemoteSettings();if(settings){localSaveSettings(settings);renderSettings()}
      }
      if(failed||recovery.length){markDirty();if(!failed)setCloudState('waiting','Inventario actualizado. Revisa las fichas locales antes de publicarlas.');return false}
      clearDirty();localStorage.setItem(LAST_SYNC_KEY,new Date().toISOString());
      setCloudState('synced','Sincronizado · '+items.length);
      if(showMessage)toast('Inventario compartido actualizado');
      return true;
    }catch(e){markDirty();setCloudError(e.message);return false}
    finally{syncing=false}
  }
  function syncAll(show=false){return queue(()=>reconcile(show))}
  function wrapStorageFunctions(){
    if(wrapped||!db)return false;wrapped=true;
    localGetAll=dbGetAll;localDelete=dbDelete;localClear=dbClear;localSaveSettings=saveSettings;localGetSettings=getSettings;
    dbPut=item=>queue(async()=>{
      if(!teamMember?.owner_user_id)throw Error('Inicia sesión');
      const pending={...item,_pendingOwner:teamMember.owner_user_id};
      await writeBatch([pending]);markDirty();
      await reconcile();
      return !(await localGetAll()).some(r=>r.id===item.id&&r._pendingOwner);
    });
    dbDelete=id=>queue(async()=>{
      if(!teamMember)return false;
      try{await deleteRemoteItem(id);await writeBatch([],[id]);await reconcile();return true}
      catch(e){setCloudError(e.message);markDirty();return false}
    });
    dbClear=()=>queue(async()=>{
      if(!teamMember)throw Error('Inicia sesión');
      await deleteAllRemote();await localClear();localStorage.removeItem(pendingKey);localStorage.removeItem(previousIds);
    });
    document.getElementById('settingsForm').addEventListener('submit',()=>{
      if(teamMember)queue(async()=>{try{await saveRemoteSettings();toast('Ajustes sincronizados')}catch(e){markDirty();setCloudError(e.message)}});
    });
    return true;
  }
  function safeToPoll(){
    if(document.visibilityState!=='visible'||syncing||!cloudUser||!teamMember)return false;
    if(document.querySelector('dialog[open]'))return false;
    const active=document.querySelector('.panel.active')?.id;return active!=='new'&&active!=='settings';
  }
  function startAutoSync(){
    setInterval(()=>{if(safeToPoll())syncAll(false);},5000);
    window.addEventListener('online',()=>syncAll(false));
    window.addEventListener('focus',()=>{if(safeToPoll())syncAll(false);});
    document.addEventListener('visibilitychange',()=>{if(safeToPoll())syncAll(false);});
  }

  async function initCloud(){
    installHeaderStatus();installCloudUi();
    let tries=0;while((!db||typeof dbGetAll!=='function')&&tries<60){await new Promise(r=>setTimeout(r,100));tries++;}
    if(!wrapStorageFunctions()){cloudReady=false;setCloudError('No se pudo preparar el almacenamiento local.');setCloudState('error','Sin conexión');return;}
    cloudReady=true;await refreshSession();if(cloudUser&&teamMember)await syncAll(false);else renderCloudSession();startAutoSync();
  }

  window.PazSaleCloud={isRecovery:id=>recoveryIds.has(id),sync:()=>syncAll(true),getUser:()=>cloudUser,getTeam:()=>teamMember,refreshSession};
  initCloud();
})();
