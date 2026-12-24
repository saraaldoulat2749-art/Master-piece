"""Generate MVC page controllers and the legacy redirect map from the page inventory.

Run from the repository root after changing the inventory. This does not modify views.
"""
import json
from pathlib import Path

# area, controller, action, Razor view, access, former page paths
PAGES = []
def page(area, controller, action, view, access, *legacy):
    PAGES.append(dict(area=area, controller=controller, action=action, view=view, access=access, legacy=list(legacy)))

for action in ('Index', 'Master'):
    page('', 'Home', action, f'Home/{action}', 'public', f'/Home/{action}.html')
for name in ('About', 'Contact', 'Nav', 'Footer'):
    page('', name, 'Index', f'{name}/index', 'public', f'/{name}/index.html')
page('', 'Auth', 'Login', 'Auth/login', 'public', '/log in/login.html')
page('', 'Auth', 'Register', 'Auth/register', 'public', '/log in/register.html')
page('', 'Auth', 'ForgotPassword', 'Auth/forgot-password', 'public', '/log in/forgot-password.html')
page('', 'Auth', 'ChangePassword', 'Auth/change-password', 'public', '/log in/change-password.html')
page('', 'Services', 'Index', 'services/index', 'public', '/services/index.html')
for action in ('appointments', 'elderly', 'medicine', 'store'):
    page('', 'Services', action.title(), f'services/details/{action}', 'public', f'/services/details/{action}.html')
for action, view in [('Index','index'), ('HomeCare','home-care'), ('HospitalCompanion','hospital-companion'), ('SelectNurse','select-nurse')]:
    page('', 'CareRequests', action, f'CareRequests/{view}', 'public' if action == 'Index' else 'user', f'/elederly/{view}.html')
page('', 'Store', 'Index', 'Store/index', 'public', '/Store/index.html')
for action in ('Checkout', 'Confirmation'):
    page('Patient', 'Basket', action, f'Store/Basket/{action.lower()}', 'user', f'/Store/Basket/{action.lower()}.html')
for action in ('Index', 'Invoices', 'Payment'):
    page('Patient', 'Profile', action, f'Profile/{action.lower()}', 'user', f'/Profile/{action.lower()}.html')
for action in ('Index', 'Time', 'Review', 'Payment', 'Success'):
    view = 'Appointments/index' if action == 'Index' else f'Appointments/{action}/index'
    legacy = '/Book/index.html' if action == 'Index' else f'/Book/{action}/index.html'
    page('Patient', 'Appointments', action, view, 'user', legacy)
for action in ('Index', 'Success'):
    page('Patient', 'Payment', action, f'Payment/{action.lower()}', 'user', f'/payment/{action.lower()}.html')
for name in ('Doctor', 'Nurse'):
    page(name, 'Dashboard', 'Index', f'{name}/index', name.lower(), f'/{name}/index.html')
for name in ('Doctor', 'Nurse', 'Pharmacy'):
    page('', 'Verification', name, f'ProfessionalVerification/{name}Verification/index', 'public', f'/{name}Verification/index.html')
for controller, action, view, legacy, access in [
    ('Dashboard','Index','dashboard','dashboard','pharmacyOrAdmin'),
    ('Search','Index','index','index','public'), ('Search','Results','results','results','public'),
    ('Orders','Create','order','order','user'), ('Orders','Index','orders','orders','user'),
    ('Orders','Manage','manage-order','manage-order','pharmacyOrAdmin'),
    ('Orders','Confirmation','order-confirmed','order-confirmed','user'),
    ('Payments','Index','payment','payment','user'), ('Medicines','Add','add-medicine','add-medicine','pharmacyOrAdmin'),
    ('Profile','Index','profile','profile','pharmacyOrAdmin')]:
    page('Pharmacy', controller, action, f'Pharmacy/{view}', access, f'/Pharmacy/{legacy}.html')
page('', 'Assistant', 'Preview', 'AI/robot-preview', 'public', '/AI/robot-preview.html')
page('', 'Notifications', 'Index', 'shared/notifications', 'public', '/shared/notifications.html')
page('Admin', 'Dashboard', 'Index', 'Admin/index', 'admin', '/Admin/index.html')
for name in ('AIServices','Appointments','CareRequests','Commissions','ContactMessages','Doctors','Nurses','Orders','Pharmacies','Products','Revenue','Users'):
    page('Admin', name, 'Index', f'Admin/{name}/index', 'admin', f'/Admin/{name}/index.html')
page('Admin', 'Pharmacies', 'Profile', 'Admin/Pharmacies/profile', 'admin', '/Admin/Pharmacies/profile.html')

ACCESS = {'public':'AllowAnonymous', 'authenticated':'Authorize', 'user':'Authorize(Roles = "user")',
          'admin':'Authorize(Roles = "admin")', 'doctor':'Authorize(Roles = "doctor")',
          'nurse':'Authorize(Roles = "nurse")', 'pharmacyOrAdmin':'Authorize(Roles = "pharmacy,admin")'}
root = Path(__file__).resolve().parents[1]
groups = {}
aliases = {}
for p in PAGES:
    p['url'] = '/' + '/'.join(x for x in (p['area'], p['controller'], p['action']) if x)
    view_path = '/' + p['view'] + '.html'
    # Index views lived at .../index.html, including the nested appointment steps.
    # The former catch-all also accepted /Views-prefixed versions of legacy paths.
    original_paths = p['legacy'] + [view_path]
    root_aliases = {
        '/Admin/Dashboard/Index': ['/Admin', '/Admin/'],
        '/Doctor/Dashboard/Index': ['/Doctor', '/Doctor/'],
        '/Nurse/Dashboard/Index': ['/Nurse', '/Nurse/'],
        '/Pharmacy/Search/Index': ['/Pharmacy', '/Pharmacy/'],
        '/Patient/Appointments/Index': ['/Book', '/Book/'],
        '/CareRequests/Index': ['/elederly', '/elederly/'],
    }.get(p['url'], [])
    p['legacy'] = list(dict.fromkeys(original_paths + ['/Views' + path for path in original_paths] + root_aliases))
    for legacy in p['legacy']:
        key = legacy.lower()
        if key in aliases and aliases[key] != p['url']:
            raise ValueError(f'Conflicting alias {legacy}: {aliases[key]} / {p["url"]}')
        aliases[key] = p['url']
    groups.setdefault((p['area'],p['controller']), []).append(p)

out = ['// Generated by scripts/generate-page-routes.py. Do not edit directly.',
       'using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;',
       'namespace CarePlus.Mvc.Pages {',
       'public abstract class RazorPageController : Controller {',
       '    [NonAction] protected IActionResult PageView(string view) {',
       '        Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";',
       '        Response.Headers.Pragma = "no-cache";',
       '        Response.Headers.Expires = "0";',
       '        return View("~/Views/" + view + ".cshtml");',
       '    }', '}', '}']
for (area, controller), pages in groups.items():
    namespace = 'CarePlus.Mvc.Pages.' + (area or 'Public')
    out += [f'namespace {namespace} {{']
    if area: out += [f'[Area("{area}")]']
    out += [f'public sealed class {controller}Controller : RazorPageController {{']
    for p in pages:
        if controller == 'Verification' and p['action'] == 'Doctor':
            out += [
                '    [HttpGet, AllowAnonymous] public IActionResult Doctor(string flow = "") {',
                '        if (!string.Equals(flow, "signup", StringComparison.OrdinalIgnoreCase)) return Redirect("/Home/Master");',
                f'        return PageView("{p["view"]}");',
                '    }'
            ]
        else:
            out += [f'    [HttpGet, {ACCESS[p["access"]]}] public IActionResult {p["action"]}() => PageView("{p["view"]}");']
    out += ['}', '}']
out += ['namespace CarePlus.Mvc.Routing {', 'public static class LegacyPageRoutes {',
        '    private static readonly Dictionary<string,string> Routes = new(StringComparer.OrdinalIgnoreCase) {']
for key, url in aliases.items(): out += [f'        [{json.dumps(key, ensure_ascii=False)}] = {json.dumps(url)},']
out += ['    };', '    public static bool TryResolve(string path, out string url) => Routes.TryGetValue(path, out url!);', '}', '}']
target = root / 'Controllers/Pages/RazorPages.generated.cs'; target.parent.mkdir(parents=True, exist_ok=True)
target.write_text('\n'.join(out) + '\n', encoding='utf-8')
target = root / 'Routing/page-routes.json'; target.parent.mkdir(exist_ok=True)
target.write_text(json.dumps(PAGES, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'Generated {len(PAGES)} MVC pages and {len(aliases)} legacy aliases')
