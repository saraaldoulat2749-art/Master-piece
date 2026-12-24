"""Exercise admin counts and license renewal using the disposable SQL test database."""
from pathlib import Path
import json
import os
import re
import runpy
import subprocess
import urllib.request
import uuid

fixture = runpy.run_path(str(Path(__file__).with_name('ai-role-integration.py')))


def check_workspace(base, marker, password, clients, own, other):
    admin, doctor = clients['admin'], clients['doctor']
    snapshot = admin.ok('/api/user/bootstrap')
    counts = snapshot['orderCounts']
    assert counts['store'] == sum(o['source'] == 'store-checkout' for o in snapshot['orders'])
    assert counts['pharmacy'] == sum(o['source'] == 'pharmacy-order' for o in snapshot['orders'])
    assert counts['total'] == counts['store'] + counts['pharmacy']
    assert counts['pharmacy'] >= 2
    doctor_id = next(u['id'] for u in snapshot['users'] if u['email'] == f'{marker}-doctor@example.test')
    assert not any(r['userId'] == doctor_id for r in snapshot['licenseRenewals']), 'Initial approvals are not renewals'
    assert doctor.call('/api/professional-verification/doctor/renewal', 'POST',
                       dict(licenseNumber='TEST', licenseExpiry='2099-01-01', documentId=0))[0] == 400

    boundary = 'nabda-test-' + uuid.uuid4().hex
    content = b''
    for key, value in [('role', 'doctor'), ('documentType', 'renewedLicense')]:
        content += f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
    content += (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="license.pdf"\r\n'
                'Content-Type: application/pdf\r\n\r\n').encode() + b'%PDF-1.4\nTest license\n' + f'\r\n--{boundary}--\r\n'.encode()
    csrf = doctor.call('/api/auth/antiforgery')[1]['token']
    request = urllib.request.Request(base + '/api/professional-verification/documents', data=content, method='POST',
        headers={'Content-Type': 'multipart/form-data; boundary=' + boundary, 'X-CSRF-TOKEN': csrf})
    with doctor.opener.open(request, timeout=35) as response:
        document_id = json.load(response)['id']
    application_id = None
    try:
        result = doctor.ok('/api/professional-verification/doctor/renewal', 'POST',
                           dict(licenseNumber='TEST-RENEWAL', licenseExpiry='2099-01-01', documentId=document_id))
        application_id = result['applicationId']
        snapshot = admin.ok('/api/user/bootstrap')
        renewal = next(r for r in snapshot['licenseRenewals'] if r['id'] == str(application_id))
        assert renewal['status'] == 'Pending' and renewal['document']['id'] == document_id
        if os.environ.get('ADMIN_COMPLIANCE_BROWSER') == '1':
            session = next(c.value for c in admin.cookies if c.name == 'CarePlus.Mvc.Session')
            payload = dict(base=base, session=session, counts=counts, pendingId=application_id)
            subprocess.run(['node', str(fixture['ROOT'] / 'tests/admin-compliance-browser.mjs')],
                           cwd=fixture['ROOT'], check=True, timeout=120,
                           env=dict(os.environ, ADMIN_COMPLIANCE_TEST=json.dumps(payload)))
        assert clients['doctor2'].call(f'/api/professional-verification/documents/{document_id}')[0] == 404
        assert admin.call(f'/api/professional-verification/{application_id}/review', 'POST',
                          dict(decision='approve', reason=''))[0] == 200
        snapshot = admin.ok('/api/user/bootstrap')
        assert next(r for r in snapshot['licenseRenewals'] if r['id'] == str(application_id))['status'] == 'Approved'
    finally:
        if application_id is not None:
            fixture['sql']('DELETE FROM dbo.Notification WHERE Title=@title AND RIGHT(Message,LEN(@suffix))=@suffix',
                           title='License renewal requested', suffix=f'[[nabda:Application:{application_id}]]')
        rows = fixture['sql']('SELECT FileUrl FROM dbo.Document WHERE DocumentID=@id', id=int(document_id))
        if rows and re.fullmatch(r'[0-9a-fA-F]{32}', rows[0]['FileUrl']):
            directory = (fixture['ROOT'] / 'App_Data' / 'Documents').resolve()
            path = directory / rows[0]['FileUrl']
            path.unlink(missing_ok=True)
            path.with_suffix('.json').unlink(missing_ok=True)
    print('PASS: server order counts, initial approval exclusion, renewal upload and approval')


if __name__ == '__main__':
    fixture['main'](check_workspace)
