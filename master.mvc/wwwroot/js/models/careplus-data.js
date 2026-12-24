/* SQL-backed reads and account mutations; UI reads use the hydrated page cache. */
(() => {
  const collections = ["categories", "users", "doctorProfiles", "appointments", "products", "pharmacies", "careRequests", "orders", "notifications", "professionalApplications", "licenseRenewals"];
  const appRoot = new URL("../", document.currentScript.src);
  const id = () => globalThis.crypto?.randomUUID?.() || `cp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let data = Object.fromEntries(collections.map(name => [name, []]));

  let serverData = {};
  window.CarePlusPending = (async () => {
  try {
    serverData=await window.CarePlusApi.request('/api/user/bootstrap');
    if(serverData.ok===false) throw new Error(serverData.error);
    for(const name of collections) data[name]=serverData[name] || [];
    if(serverData.commissionSettings) window.CarePlusPageState.values.setItem("careplusCommissionSettingsV1",JSON.stringify(serverData.commissionSettings));
    for(const profile of serverData.doctorProfiles || []) {
      window.CarePlusPageState.values.setItem('careplusDoctorProfileV1:'+profile.doctorId,JSON.stringify(profile));
      const hours=(serverData.doctorSchedules || []).filter(row=>row.doctorId===profile.doctorId);
      window.CarePlusPageState.values.setItem('careplusDoctorScheduleV1:'+profile.doctorId,JSON.stringify({
        days:hours.map(row=>row.day%7), start:hours[0]?.start || '00:00', end:hours[0]?.end || '00:00',duration:30,
        breakStart:hours[0]?.breakStart || '',breakEnd:hours[0]?.breakEnd || '',
        dayHours:Object.fromEntries(hours.map(row=>[row.day%7,{start:row.start,end:row.end}])),
        holidays:(serverData.doctorHolidays || []).filter(row=>row.doctorId===profile.doctorId)
      }));
    }
    for(const profile of serverData.nurseProfiles || []) {
      const user=data.users.find(row=>row.nurseId===profile.nurseId);
      const hours=(serverData.nurseSchedules || []).filter(row=>row.nurseId===profile.nurseId);
      if(user) Object.assign(user,profile,{workSchedule:{days:hours.map(row=>row.day%7),start:hours[0]?.start,end:hours[0]?.end}});
      window.CarePlusPageState.values.setItem('carePlusNurseProfileV1:'+profile.nurseId,JSON.stringify({...profile,workSchedule:user?.workSchedule}));
    }
    for(const pharmacy of data.pharmacies) pharmacy.medicines=(pharmacy.inventory || []).map(item=>item.name.toLowerCase());
    write();
  } catch(error) {
    const failure = new Error('Account data could not be loaded. Please refresh or try again later.');
    failure.translationKey = 'errors.accountLoad';
    throw failure;
  }
  })();
  const write = () => window.dispatchEvent(new CustomEvent('careplus:data',{detail:{data}}));
  let refreshInFlight = null;
  let refreshRequestedAgain = false;
  async function refresh() {
    if (refreshInFlight) {
      refreshRequestedAgain = true;
      return refreshInFlight;
    }
    const task = (async () => {
      do {
        refreshRequestedAgain = false;
        serverData = await window.CarePlusApi.request('/api/user/bootstrap');
        let changed = false;
        for(const name of collections) {
          const next = serverData[name] || [];
          if (JSON.stringify(data[name]) !== JSON.stringify(next)) changed = true;
          data[name] = next;
        }
        if(serverData.commissionSettings) window.CarePlusPageState.values.setItem("careplusCommissionSettingsV1",JSON.stringify(serverData.commissionSettings));
        if (changed) write();
      } while (refreshRequestedAgain);
      return serverData;
    })();
    refreshInFlight = task;
    try { return await task; }
    finally { if (refreshInFlight === task) refreshInFlight = null; }
  }
  async function save(method,name,recordId,row) {
    try {
      let url='/api/user/records/'+encodeURIComponent(name)+(recordId ? '/'+encodeURIComponent(recordId) : '');
      if(name==='users') {
        const admin=window.CarePlusAuth?.hasDemoAdminSession?.();
        if(admin && (!recordId || String(recordId)!==window.CarePlusServerAccount?.id)) {url='/api/admin/users'+(recordId?'/'+encodeURIComponent(recordId):'');method=recordId?'PUT':'POST';}
        else url='/api/user/profile';
      }
      if(name==='pharmacies') {
        if(!recordId) throw new Error('Pharmacy accounts must be created through registration and verification.');
        url='/api/pharmacy/'+encodeURIComponent(recordId);method='PUT';
      }
      if(name==='products') {
        url='/api/store/products'+(recordId?'/'+encodeURIComponent(recordId):'');method=recordId?'PUT':'POST';
        row={name:row.name,categoryId:Number(row.category),price:Number(row.price),quantity:Number(row.quantity),description:row.description||'',isActive:row.isActive??row.status==='Available'};
      }
      const result=await window.CarePlusApi.request(url,{method,body:row});
      if(!result.record) throw new Error('No saved record was returned.');
      const index=data[name].findIndex(item=>String(item.id)===String(result.record.id));
      if(index>=0) data[name][index]={...data[name][index],...result.record}; else data[name].push(result.record);
      if(name==='users' && window.CarePlusServerAccount?.id===String(result.record.id)) Object.assign(window.CarePlusServerAccount,result.record);
      window.CarePlusDataError='';write();return {...result.record};
    } catch(error) {window.CarePlusDataError=error.message;window.dispatchEvent(new CustomEvent('careplus:save-error',{detail:error.message}));return null;}
  }
  const api={
    mode:'server',refresh,
    orderCounts:()=>serverData.orderCounts ? {...serverData.orderCounts} : null,
    newestFirst:rows=>[...rows].sort((a,b)=>(Date.parse(b.createdAt||b.placedAt)||0)-(Date.parse(a.createdAt||a.placedAt)||0)),
    list:name=>(data[name]||[]).map(row=>({...row})),
    get(name,id) {const row=data[name]?.find(item=>String(item.id)===String(id));return row?{...row}:null;},
    create(name,row) {return save('POST',name,null,row);},
    createAsync(name,row) {return save('POST',name,null,row);},
    async updateAccountStatus(id,status) {
      if(!['Active','Inactive'].includes(status)) return false;
      try {
        await window.CarePlusApi.request('/api/admin/users/'+encodeURIComponent(id),{method:'PATCH',body:{status}});
        await refresh();return true;
      } catch(error) {window.CarePlusDataError=error.message;return false;}
    },
    update(name,id,changes) {return this.updateAsync(name,id,changes);},
    updateAsync(name,id,changes) {
      const current=data[name]?.find(item=>String(item.id)===String(id));
      if(name==='products') return save('PATCH',name,id,{...current,...changes,isActive:changes.archived!==undefined?!changes.archived:(changes.status??current?.status)==='Available'});
      return save('PATCH',name,id,name==='users'?{...current,...changes}:changes);
    },
    async remove(name,id) {
      try {await window.CarePlusApi.request(name==='users'?'/api/admin/users/'+encodeURIComponent(id):name==='notifications'?'/api/user/notifications/'+encodeURIComponent(id):'/api/user/records/'+encodeURIComponent(name)+'/'+encodeURIComponent(id),{method:'DELETE'});await refresh();return true;}
      catch(error) {window.CarePlusDataError=error.message;return false;}
    },
    upsertDemoUser(identity) {return this.list('users').find(u=>u.email?.toLowerCase()===String(identity).toLowerCase()||u.phone===identity)||null;},
    subscribe(callback) {window.addEventListener('careplus:data',callback);return ()=>window.removeEventListener('careplus:data',callback);}
  };
  window.CarePlusData=api;
})();
