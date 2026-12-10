import * as fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

export async function runNoPersistenceTests() {
  const root = new URL('../', import.meta.url);
  let checks = 0;
  function assert(condition, message) { checks++; if (!condition) throw new Error(message); }
  const source = name => fs.readFile(new URL(name, root), 'utf8');
  function page() {
    const context = vm.createContext({ URL, console, Map, Set, Date, setInterval() { return 0; },
      CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
      document: { currentScript: { src: 'https://careplus.test/models/careplus-data.js' } },
      window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} }
    });
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
      Object.defineProperty(context, name, { get() { throw new Error(`Unexpected browser persistence: ${name}`); } });
      Object.defineProperty(context.window, name, { get() { throw new Error(`Unexpected browser persistence: ${name}`); } });
    }
    return context;
  }
  async function load(context, name) { vm.runInContext(await source(name), context, { filename: name }); }
  const context = page();
  await load(context, 'models/page-state.js');
  await load(context, 'models/careplus-data.js');
  await load(context, 'models/careplus-pharmacy.js');
  await load(context, 'models/careplus-clinic.js');
  await load(context, 'models/nurse-availability.js');
  await load(context, 'models/doctor-documents.js');
  const data = context.window.CarePlusData;
  for (const collection of ['users', 'products', 'pharmacies', 'appointments', 'careRequests', 'orders', 'notifications', 'professionalApplications', 'licenseRenewals']) {
    assert(data.list(collection).length === 0, `${collection} starts empty`);
  }
  assert(data.upsertDemoUser('someone@example.test') === null, 'Identity lookup cannot invent an account');
  data.create('products', { id: 'entered-product', name: 'Entered by user' });
  assert(data.get('products', 'entered-product')?.name === 'Entered by user', 'Explicit edits work within current page');
  context.window.CarePlusPageState.values.setItem('draft', 'current page');
  const documents = context.window.CarePlusDoctorDocuments;
  await documents.put('attachment', { name: 'attachment.pdf', type: 'application/pdf', size: 10 });
  assert((await documents.get('attachment'))?.name === 'attachment.pdf', 'File available within current page');
  const fresh = page();
  for (const name of ['models/page-state.js', 'models/careplus-data.js', 'models/doctor-documents.js']) await load(fresh, name);
  assert(fresh.window.CarePlusData.list('products').length === 0, 'Navigation or reload discards records');
  assert(fresh.window.CarePlusPageState.values.getItem('draft') === null, 'Navigation or reload discards drafts');
  assert(await fresh.window.CarePlusDoctorDocuments.get('attachment') === null, 'Navigation or reload discards files');
  const files = await fs.readdir(root, { recursive: true });
  for (const file of files.filter(name => /\.(js|html)$/.test(name) && !name.startsWith('tests') && !name.startsWith('.git'))) {
    const text = await source(file.replaceAll('\\', '/'));
    assert(!/\b(?:localStorage|sessionStorage|indexedDB)\b/.test(text), `${file} has no browser persistence API`);
    if (file.endsWith('.js')) new vm.Script(text, { filename: file });
    if (file.endsWith('.html') && /<head[\s>]/i.test(text)) {
      const script = text.match(/<script\s+src="([^"]*page-state\.js)"/);
      assert(script, `${file} loads transient UI state`);
      assert(text.indexOf(script[0]) === text.indexOf('<script'), `${file} loads state before other scripts`);
      await fs.access(new URL(path.posix.join(path.posix.dirname(file.replaceAll('\\', '/')), script[1]), root));
    }
  }
  return { checks, passed: true };
}
