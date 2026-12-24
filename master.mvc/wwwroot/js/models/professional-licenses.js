/* Frontend simulation only. A backend must enforce this policy and review uploads.
 * License dates are valid through the specified day in Asia/Amman.
 * Account activation, initial verification and license validity are independent.
 */
(() => {
  const viewsRoot = new URL('../', document.currentScript?.src || location.href);
  const roles = ['doctor', 'nurse', 'pharmacy'];
  const data = () => window.CarePlusData;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  function validDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  }
  function findUser(role, id) {
    return data()?.list('users').find(user => String(user.role || '').toLowerCase() === role
      && [user.id, user[`${role}Id`]].some(value => value != null && String(value) === String(id)));
  }
  const currentProfessional = role => window.CarePlusAuth?.[{ doctor: 'demoDoctorAccount', nurse: 'demoNurseAccount', pharmacy: 'demoPharmacyAccount' }[role]]?.();
  function application(user, role) {
    const apps = data()?.list('professionalApplications').filter(item => item.role === role && String(item.userId) === String(user.id)) || [];
    return apps.filter(item => item.status === 'Approved').sort((a,b) => Number(b.id)-Number(a.id))[0] || apps.sort((a,b) => Number(b.id)-Number(a.id))[0];
  }
  function licenseState(user, role = String(user?.role || '').toLowerCase()) {
    if (!user || !roles.includes(role)) return { valid: false, code: 'unavailable', message: 'Professional account unavailable.' };
    const app = application(user, role);
    const approved = user.professionalLicense;
    const expiry = String(approved ? approved.expiresOn || '' : app?.licenseExpiry ?? user.licenseExpiry ?? '').trim();
    const verified = (!app || app.status === 'Approved')
      && (!user.approvalStatus || ['approved', 'verified'].includes(String(user.approvalStatus).toLowerCase()))
      && (!user.verificationStatus || ['approved', 'verified'].includes(String(user.verificationStatus).toLowerCase()));
    const active = user.IsActive !== false && user.isActive !== false && !user.archived && !user.archivedAt
      && String(user.accountStatus || user.status || 'Active').toLowerCase() === 'active';
    const expired = Boolean(expiry && validDate(expiry) && expiry < today());
    const invalidDate = Boolean(expiry && !validDate(expiry));
    const code = !verified ? 'unverified' : invalidDate ? 'invalid' : expired ? 'expired' : 'valid';
    const message = code === 'expired' ? 'Your professional license has expired. Renew it and obtain Admin approval before providing new services.'
      : code === 'unverified' ? 'Professional verification is required before providing services.'
      : code === 'invalid' ? 'Your license expiration date needs to be corrected and reviewed.'
      : expiry ? `License valid through ${expiry}.` : 'License has no recorded expiration date.';
    const renewals = (data()?.list('licenseRenewals') || []).filter(item => item.role === role && String(item.userId) === String(user.id));
    return { valid: verified && !expired && !invalidDate, active, canProvideServices: active && verified && !expired && !invalidDate,
      code, message, expiresOn: expiry, number: approved?.number || app?.licenseNumber || user.licenseNumber || '',
      document: approved?.document || app?.documents?.[role === 'pharmacy' ? 'pharmacyLicense' : 'practiceLicense'],
      pending: renewals.find(item => item.status === 'Pending'), latest: renewals.slice().sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))[0] };
  }
  function canProvide(role, id) {
    if (role === 'pharmacy') {
      const pharmacy = data()?.get('pharmacies', id);
      if (!pharmacy || pharmacy.IsActive === false || pharmacy.isActive === false || pharmacy.deleted || pharmacy.archived || pharmacy.archivedAt
        || ['inactive', 'disabled', 'deleted', 'removed'].includes(String(pharmacy.status || 'Active').toLowerCase())) return false;
    }
    const user = findUser(role, id);
    // Existing pharmacies may have no linked account. Their explicit license date still applies.
    if (!user && role === 'pharmacy') {
      const pharmacy = data()?.get('pharmacies', id);
      if (!pharmacy) return false;
      if (data().list('users').some(item => String(item.pharmacyId || '') === String(id))) return false;
      const expiry = String(pharmacy.licenseExpiry || '').trim();
      return pharmacy.IsActive !== false && pharmacy.isActive !== false && !pharmacy.archived && !pharmacy.archivedAt
        && !['inactive', 'disabled', 'deleted', 'removed'].includes(String(pharmacy.status || 'Active').toLowerCase())
        && (!expiry || validDate(expiry) && expiry >= today());
    }
    return licenseState(user, role).canProvideServices === true;
  }
  async function submitRenewal(role,values) {
    try {const result=await window.CarePlusApi.request('/api/professional-verification/'+role+'/renewal',{method:'POST',body:values});await data().refresh();return {ok:true,record:data().get('professionalApplications',result.applicationId)};}catch(error){return {ok:false,error:error.message};}
  }
  async function reviewRenewal(id,decision,reason='') {return (await window.CarePlusAuth.reviewDoctorApplication(id,decision,reason));}
  window.CarePlusLicenses = { today, validDate, findUser, licenseState, canProvide, submitRenewal, reviewRenewal, currentProfessional,
  };
  let lastDay = today();
  function refreshDate() {
    const day = today();
    if (day === lastDay) return;
    lastDay = day;
    window.dispatchEvent(new CustomEvent('careplus:license-policy'));
  }
  setInterval(refreshDate, 60000);
  window.addEventListener('focus', refreshDate);
  // API-shaped methods above can be replaced with backend requests without changing dashboard UI.
})();
