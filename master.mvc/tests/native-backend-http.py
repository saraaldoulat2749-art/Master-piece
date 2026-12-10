"""Read-only HTTP/security checks; start the app on CAREPLUS_TEST_URL first."""
import json, os, urllib.request, urllib.error, http.cookiejar
base = os.environ.get('CAREPLUS_TEST_URL', 'http://127.0.0.1:5089')
client = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def call(path, data=None, csrf=None, method=None):
    headers = {'Content-Type': 'application/json'}
    if csrf: headers['X-CSRF-TOKEN'] = csrf
    request = urllib.request.Request(base+path, data=None if data is None else json.dumps(data).encode(), headers=headers, method=method)
    try: response = client.open(request, timeout=10)
    except urllib.error.HTTPError as error: response = error
    return response.status, response.read()
checks = 0
status, raw = call('/api/auth/antiforgery'); assert status == 200
token = json.loads(raw)['token']; checks += 1
for path in ['/api/auth/login','/api/auth/register','/api/auth/reset-password','/api/auth/logout','/api/user/state']:
    status, _ = call(path, {}); assert status == 400, (path,status); checks += 1
for path, body in [('/api/auth/login',{'email':'bad','password':'short'}),('/api/auth/register',{'name':'a','email':'bad','phone':'1','password':'short','role':'admin'}),('/api/auth/reset-password',{'token':'bad','password':'short'}),('/api/user/state',{'key':'careplusDemoCredentialsV1','value':'x'})]:
    status, raw = call(path,body,token); assert status == 400,(path,status,raw); checks += 1
status, raw = call('/api/auth/me'); assert status == 200 and json.loads(raw)['account'] is None; checks += 1
for path, method, body in [('/api/user/profile','PATCH',{'name':'Test User','email':'test@example.test','phone':'0790000000'}),('/api/store/orders','POST',{'items':[{'productId':1,'quantity':1}],'deliveryAddress':'Test address'}),('/api/store/orders','GET',None),('/api/store/products','POST',{'name':'Test','categoryId':1,'price':1,'quantity':1})]:
    status, _ = call(path,body,token,method); assert status == 401,(path,status); checks += 1
status, _ = call('/api/auth/logout',{},token); assert status == 200; checks += 1
for page in ['/log%20in/login.html','/log%20in/register.html','/Store/index.html']:
    status, raw = call(page); assert status == 200 and b'backend-client.js' in raw and b'application/careplus-script' in raw; checks += 1
print(f'PASS: {checks} HTTP security and Razor rendering checks (no database writes)')
