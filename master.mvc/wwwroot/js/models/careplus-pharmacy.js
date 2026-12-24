(() => {
  const DEFAULT_PHARMACY_ID=''; const DEFAULT_DELIVERY_FEE=2;
  const SETTINGS_KEY='careplusCommissionSettingsV1';
  const readJson=(key,fallback)=>{try{return JSON.parse(window.CarePlusPageState.values.getItem(key)||'null')||fallback;}catch{return fallback;}};
  const get=id=>window.CarePlusData.get('pharmacies',id);
  const currentCustomer=()=>{
    const account=window.CarePlusServerAccount;
    if(!account||String(account.role||'').toLowerCase()!=='user')return null;
    return {userId:String(account.userId),name:account.name||'',email:account.email||'',phone:account.phone||''};
  };
  const isExpired=item=>{
    const expiry=String(item?.expiry||item?.expiresAt||'').trim();
    if(!expiry)return false;
    const date=new Date(`${expiry}T23:59:59.999Z`);
    return Number.isNaN(date.getTime())||date.getTime()<Date.now();
  };
  const isActivePharmacy=p=>p && p.status==='Active';
  const listOrders=id=>window.CarePlusData.list('orders').filter(o=>o.source==='pharmacy-order'&&(!id||String(o.pharmacyId)===String(id)));
  const effectiveRate=id=>Number(settings().pharmacyRates?.[String(id)]??settings().defaultRate??0);
  async function result(promise) {const row=await promise;return row?{ok:true,order:row}:{ok:false,error:window.CarePlusDataError||'Your change could not be saved.'};}
  async function createOrder(order) {return (await result((await window.CarePlusData.create('orders',{...order,source:'pharmacy-order'}))));}
  async function setOrderStatus(id,status,options={}) {return (await result((await window.CarePlusData.update('orders',id,{status,reason:options.reason}))));}
  async function cancelCustomerOrder(id,userId,reason) {return (await setOrderStatus(id,'Cancelled',{reason}));}
  async function confirmCustomerReceipt(id) {return (await setOrderStatus(id,'Completed'));}
  async function updatePharmacy(id,changes) {
    try {await window.CarePlusApi.request('/api/pharmacy/'+encodeURIComponent(id),{method:'PUT',body:changes});await window.CarePlusData.refresh();return get(id);}catch(error){window.CarePlusDataError=error.message;return null;}
  }
  async function setAccountStatus(id,status) {
    if(!['Active','Inactive'].includes(status))return false;
    try {await window.CarePlusApi.request('/api/admin/pharmacies/'+encodeURIComponent(id)+'/status',{method:'PATCH',body:{status}});await window.CarePlusData.refresh();return true;}
    catch(error){window.CarePlusDataError=error.message;return false;}
  }
  function settings() {return {...{defaultRate:20,doctorCommissionRate:0,careCommissionRate:20,pharmacyRates:{},doctorRates:{},careProviderRates:{},deliveryFees:{near:2,sameCity:2,far:2},deliveryFee:2},...readJson(SETTINGS_KEY,{})};}
  function effectiveDoctorRate(id) {return Number(settings().doctorRates[String(id)]??settings().doctorCommissionRate);}
  let deliveryOptions = window.CarePlusConfiguredDelivery || null;
  async function loadDeliveryOptions() { try { deliveryOptions=await window.CarePlusApi.request('/api/pharmacy/delivery-options'); return deliveryOptions; } catch { return null; } }
  function deliveryFeeForZone(zone) { const fees=deliveryOptions?.deliveryFees; return fees ? Number(fees[zone] ?? NaN) : NaN; }
  function deliveryZoneLabel(zone) {return ({near:'Nearby area',sameCity:'Same city',far:'Far area'})[zone]||'Same city';}
  async function saveSettings(values) {
    try {
      const rules=[['Doctor',values.doctorCommissionRate],['Care',values.careCommissionRate],['Pharmacy',values.defaultRate]];
      for(const [serviceType,rate] of rules) if(rate!==undefined) await window.CarePlusApi.request('/api/admin/commission-rules',{method:'POST',body:{serviceType,rate:Number(rate)}});
      for(const [serviceType,key,rateKey,profileKey] of [['Doctor','doctorId','doctorRate','doctorId'],['Care','careProviderId','careProviderRate','nurseId'],['Pharmacy','pharmacyId','pharmacyRate','pharmacyId']]) {
        if(values[key]===undefined || values[rateKey]===undefined) continue;
        const users=window.CarePlusData.list('users');
        const provider=users.find(user=>String(user[profileKey])===String(values[key]))||users.find(user=>String(user.id)===String(values[key]));
        if(!provider) throw new Error('Provider account not found.');
        await window.CarePlusApi.request('/api/admin/commission-rules',{method:values[rateKey]===''?'DELETE':'POST',body:{serviceType,providerUserId:Number(provider.id),rate:Number(values[rateKey])}});
      }
      if(values.deliveryFees!==undefined||values.deliveryFee!==undefined)throw new Error('Delivery-fee configuration has not yet been migrated.');
      await window.CarePlusData.refresh();return {ok:true,settings:settings()};
    } catch(error) {return {ok:false,error:error.message};}
  }
  const unavailable=async()=>({ok:false,error:'This action requires a verified payment or settlement workflow.'});
  function subscribe(callback) {return window.CarePlusData.subscribe(callback);}
  window.CarePlusPharmacy={DEFAULT_PHARMACY_ID,DEFAULT_DELIVERY_FEE,get,currentCustomer,isExpired,isActivePharmacy,listOrders,effectiveRate,settings,effectiveDoctorRate,deliveryFeeForZone,loadDeliveryOptions,deliveryZoneLabel,saveSettings,subscribe,createOrder,setOrderStatus,cancelCustomerOrder,confirmCustomerReceipt,updatePharmacy,setAccountStatus,bootstrap(){},auditEntries:()=>[],reviewCommission:unavailable,markCommissionPaid:unavailable,recordPaymentFailure:unavailable,refundOrder:unavailable};
})();
