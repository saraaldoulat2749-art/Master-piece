// All prices and ownership checks belong to the server. No card data is sent.
window.CarePlusSandboxPayments = {
  async start(type, targetId, button, output) {
    if (button.disabled) return;
    button.disabled = true;
    output.hidden = false;
    output.textContent = 'جارٍ إرسال طلب CliQ إلى JoPACC Sandbox…';
    try {
      const result = await window.CarePlusApi.request('/api/payments/sandbox', {
        method: 'POST', body: {type, targetId: Number(targetId),plan:type==='ai'?document.querySelector('[name="ai-plan"]:checked')?.value:undefined}
      });
      output.textContent = `${result.message} · ${Number(result.amount).toFixed(2)} ${result.currency} · ${result.status}`;
      const priceText=`JOD ${Number(result.amount).toFixed(2)}`;
      const amountIds=type==='care'?['payment-amount']:type==='pharmacy'?['paymentCommission','paymentTotal']:type==='ai'?['summary-price','summary-total']:[];
      for(const id of amountIds){const amount=document.getElementById(id);if(amount)amount.textContent=priceText;}
      if (result.paymentId && !output.nextElementSibling?.matches("[data-sandbox-status]")) {
        const status = document.createElement('button');
        status.type = 'button';status.className = button.className;status.dataset.sandboxStatus='';
        status.textContent = 'تحديث حالة Sandbox';
        output.after(status);
        status.addEventListener('click', async () => {
          status.disabled = true;
          try {
            const state = await window.CarePlusApi.request(`/api/payments/sandbox/${result.paymentId}/status`);
            output.textContent = `${state.message} · ${state.status}`;
          } catch {output.textContent = 'تعذر تحديث الحالة. لم يتم إثبات التسوية.';}
          finally {status.disabled = false;}
        });
      }
    } catch (error) {output.textContent = error.status===403?'هذا الدفع غير متاح لحسابك.':'تعذر بدء الدفع. تحقق من حالة الطلب وحاول لاحقاً.';}
    finally {button.disabled = false;}
  },
  mount(type, id, container) {
    if((!id&&type!=='ai')||!container)return;
    const button=document.createElement('button');button.type='button';button.className='btn btn-primary';
    button.textContent='CliQ عبر JoPACC Sandbox / وضع تجريبي';
    const output=document.createElement('p');output.setAttribute('role','status');
    container.append(button,output);
    button.addEventListener('click',()=>this.start(type,id,button,output));
  }
};
window.CarePlusOnReady(()=>{
  const params=new URLSearchParams(location.search);
  if(document.querySelector('#payment-content'))window.CarePlusSandboxPayments.mount('care',params.get('requestId'),document.querySelector('.payment-main'));
  else if(document.querySelector('#demoPaymentForm'))window.CarePlusSandboxPayments.mount('pharmacy',String(params.get('orderId')||'').replace(/^p-/,''),document.querySelector('#paymentCard'));
  else if(document.querySelector('#cardForm'))window.CarePlusSandboxPayments.mount('appointment',params.get('appointmentId'),document.querySelector('#cardForm')?.parentElement);
  else if(document.querySelector('[name="ai-plan"]'))window.CarePlusSandboxPayments.mount('ai',0,document.querySelector('#checkout-form')?.parentElement);
  else if(document.querySelector('#confirmed-total')){
    const saved=window.CarePlusPageState?.session.getItem('careplusLatestOrder');
    let order;try{order=JSON.parse(saved||'null');}catch{}
    if(order)window.CarePlusSandboxPayments.mount('store',String(order.id).replace(/^s-/,''),document.querySelector('main'));
  }
});
