const DB_NAME = "studygenie-files";
const STORE_NAME = "syllabus-files";
const DB_VERSION = 1;

function openFileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

export async function cacheLocalSyllabusFile(
  courseId: string | number,
  fileName: string,
  file: Blob
): Promise<void> {
  try {
    const db = await openFileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(file, `${courseId}:${fileName.toLowerCase().trim()}`);
      store.put(file, `name:${fileName.toLowerCase().trim()}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function getLocalSyllabusFile(
  courseId: string | number,
  fileName: string
): Promise<Blob | null> {
  try {
    const db = await openFileDb();
    const result = await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(`${courseId}:${fileName.toLowerCase().trim()}`);
      req.onsuccess = () => {
        if (req.result instanceof Blob) {
          resolve(req.result);
          return;
        }
        const fallbackReq = store.get(`name:${fileName.toLowerCase().trim()}`);
        fallbackReq.onsuccess = () =>
          resolve(fallbackReq.result instanceof Blob ? fallbackReq.result : null);
        fallbackReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}
