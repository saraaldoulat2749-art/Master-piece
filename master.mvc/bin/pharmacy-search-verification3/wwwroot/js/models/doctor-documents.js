(() => {
  window.CarePlusDoctorDocuments={
    async put(id,file) {const form=new FormData();form.append('file',file);form.append('role',window.CarePlusAuth.currentAccount().selectedRole||window.CarePlusAuth.currentAccount().role);form.append('documentType',String(id).split(':').at(-1));return window.CarePlusApi.request('/api/professional-verification/documents',{method:'POST',body:form});},
    async get(id) {const response=await fetch('/api/professional-verification/documents/'+encodeURIComponent(id),{credentials:'same-origin'});if(!response.ok)return null;return {id,blob:await response.blob()};},
    async remove(id) {await window.CarePlusApi.request('/api/professional-verification/documents/'+encodeURIComponent(id),{method:'DELETE'});return true;}
  };
})();
