window.CarePlusOnReady(async()=>{
 const profile=document.getElementById('profileForm');if(!profile)return;
 const panel=document.createElement('section');panel.className='panel profile-form care-services-panel';panel.innerHTML='<h2>Care services I provide</h2><p>Select the services patients can book with you.</p><div data-service-options></div><button class="button primary" type="button">Save care services</button><p role="status"></p>';profile.after(panel);
 const status=panel.querySelector('[role=status]'),button=panel.querySelector('button');
 try{const result=await window.CarePlusApi.request('/api/nurses/me/services');for(const service of result.services){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=service.id;input.checked=result.selectedIds.includes(service.id);input.dataset.careService=service.id;label.append(input,document.createTextNode(' '+service.name));panel.querySelector('[data-service-options]').append(label);}}
 catch(error){status.textContent=error.message;button.disabled=true;}
 button.addEventListener('click',async()=>{button.disabled=true;try{await window.CarePlusApi.request('/api/nurses/me/services',{method:'PUT',body:[...panel.querySelectorAll('input:checked')].map(i=>Number(i.value))});status.textContent='Care services saved.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});
});
