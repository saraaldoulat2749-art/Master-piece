window.CarePlusOnReady(async()=>{
 const profile=document.getElementById('profileForm');if(!profile)return;
 const panel=document.createElement('section');panel.className='care-services-panel';panel.innerHTML='<label class="care-services-label">Care services I provide</label><details class="care-services-dropdown"><summary>Select care services</summary><div class="care-services-menu"><label class="care-services-select-all"><input type="checkbox" data-select-all> Select all</label><div data-service-options role="group" aria-label="Care services"></div></div></details><button class="button primary" type="button">Save care services</button><p role="status"></p>';const workingHours=profile.querySelector('[name="availability"]')?.closest('label');if(workingHours)workingHours.after(panel);else profile.querySelector('.form-grid')?.append(panel);
 const summary=panel.querySelector('summary');
 const all=panel.querySelector('[data-select-all]');
 const updateSelection=()=>{const choices=[...panel.querySelectorAll('[data-care-service]')],selected=choices.filter(input=>input.checked);summary.textContent=selected.length?selected.length+' services selected':'Select care services';all.checked=choices.length>0&&selected.length===choices.length;all.indeterminate=selected.length>0&&selected.length<choices.length;};
 all.addEventListener('change',()=>{panel.querySelectorAll('[data-care-service]').forEach(input=>input.checked=all.checked);updateSelection();});
 panel.addEventListener('change',updateSelection);
 const status=panel.querySelector('[role=status]'),button=panel.querySelector('button');
 try{const result=await window.CarePlusApi.request('/api/nurses/me/services');for(const service of result.services){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=service.id;input.checked=result.selectedIds.includes(service.id);input.dataset.careService=service.id;label.append(input,document.createTextNode(' '+service.name));panel.querySelector('[data-service-options]').append(label);}}
 catch(error){status.textContent=error.message;button.disabled=true;}
 updateSelection();
 button.addEventListener('click',async()=>{button.disabled=true;try{await window.CarePlusApi.request('/api/nurses/me/services',{method:'PUT',body:[...panel.querySelectorAll('[data-care-service]:checked')].map(i=>Number(i.value))});status.textContent='Care services saved.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});
});
