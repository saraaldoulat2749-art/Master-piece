(() => {
  new MutationObserver(() => {
    document.querySelectorAll('[data-application-file],[data-document-key]').forEach(button => {
      if(button.dataset.downloadAdded)return;button.dataset.downloadAdded='true';
      const applicationId=button.dataset.applicationId||button.dataset.documentId;
      const key=button.dataset.applicationFile||button.dataset.documentKey;
      const file=window.CarePlusData?.get('professionalApplications',applicationId)?.documents?.[key];
      if(!file?.id)return;
      const link=document.createElement('a');link.textContent='Download Document';link.className=button.className;link.href='/api/professional-verification/documents/'+encodeURIComponent(file.id)+'?download=true';button.after(link);
    });
  }).observe(document.documentElement,{childList:true,subtree:true});
  window.CarePlusDoctorDocuments={
    async put(id,file) {const form=new FormData();form.append('file',file);form.append('role',window.CarePlusAuth.currentAccount?.()?.selectedRole||(location.pathname.toLowerCase().includes('/verification/pharmacy')?'pharmacy':location.pathname.toLowerCase().includes('/verification/nurse')?'nurse':'doctor'));form.append('documentType',String(id).split(':').at(-1));const t=window.sessionStorage.getItem('careplusOnboardingToken');return window.CarePlusApi.request('/api/professional-verification/documents',{method:'POST',body:form,headers:t?{'X-Onboarding-Token':t}:undefined});},
    async get(id) {const response=await fetch('/api/professional-verification/documents/'+encodeURIComponent(id),{credentials:'same-origin'});if(!response.ok)throw new Error('Document could not be opened.');return {id,blob:await response.blob(),url:'/api/professional-verification/documents/'+encodeURIComponent(id)};},
    async remove(id) {await window.CarePlusApi.request('/api/professional-verification/documents/'+encodeURIComponent(id),{method:'DELETE'});return true;}
  };
})();
