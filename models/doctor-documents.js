/* Uploaded files live only in this page's memory until navigation or reload. */
(() => {
  const documents = new Map();
  async function put(id, file) {
    const record = { id: String(id), blob: file, name: file.name, type: file.type, size: file.size };
    documents.set(String(id), record);
    const { blob, ...metadata } = record;
    return metadata;
  }
  async function get(id) { return documents.get(String(id)) || null; }
  async function remove(id) { documents.delete(String(id)); return true; }
  window.CarePlusDoctorDocuments = { put, get, remove };
})();
