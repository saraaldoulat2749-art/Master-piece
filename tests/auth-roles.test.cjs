const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const location = { href: 'http://127.0.0.1:8001/views/Home/Master.html', origin: 'http://127.0.0.1:8001', pathname: '/views/Home/Master.html' };
for (const role of ['Admin', 'Doctor', 'Nurse', 'Pharmacy', 'Customer']) {
  const account = { id: '1', email: 'test@example.test', role, selectedRole: role.toLowerCase(), approvalStatus: 'Approved', pharmacyId: '1' };
  const window = { location, CarePlusServerAccount: account, addEventListener() {} };
  const document = { currentScript: { src: 'http://127.0.0.1:8001/controllers/auth.js' }, addEventListener() {}, documentElement: {}, body: { dataset: {} } };
  vm.runInNewContext(fs.readFileSync('controllers/auth.js', 'utf8'), { window, document, location, URL, MutationObserver: class { observe() {} } });
  const auth = window.CarePlusAuth;
  for (const [expected, check] of [['Admin', 'hasDemoAdminSession'], ['Doctor', 'hasDemoDoctorSession'], ['Nurse', 'hasDemoNurseSession'], ['Pharmacy', 'hasDemoPharmacySession'], ['Customer', 'hasDemoCustomerSession']]) {
    assert.equal(auth[check](), role === expected, `${role}: ${check}`);
  }
}
console.log('All five role guards passed.');
