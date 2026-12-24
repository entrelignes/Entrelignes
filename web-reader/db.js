const DB_NAME = 'avreader';
const DB_VERSION = 2;
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  let pending;
  const resetIfCurrent = () => {
    if (dbPromise === pending) dbPromise = null;
  };
  pending = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resetIfCurrent();
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      resetIfCurrent();
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audio')) {
        const store = db.createObjectStore('audio', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('images')) {
        const store = db.createObjectStore('images', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        resetIfCurrent();
      };
      db.onversionchange = () => {
        resetIfCurrent();
        try {
          db.close();
        } catch {
          // Ignore close errors if WebKit already closed the connection.
        }
      };
      resolve(db);
    };
    request.onerror = () => {
      resetIfCurrent();
      reject(request.error || new Error('Failed to open database.'));
    };
    request.onblocked = () => {
      resetIfCurrent();
      reject(new Error('Database open was blocked by another tab.'));
    };
  });
  dbPromise = pending;
  return pending;
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function toAudioBlob(value) {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.type === 'audio/mpeg' ? value : new Blob([value], { type: 'audio/mpeg' });
  }
  return new Blob([value], { type: 'audio/mpeg' });
}

function utf8Length(text) {
  return new TextEncoder().encode(text).length;
}

function imageMimeFor(file) {
  const ext = String(file).split('.').pop().toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function toImageBlob(value, file) {
  const type = imageMimeFor(file);
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.type === type ? value : new Blob([value], { type });
  }
  return new Blob([value], { type });
}

export async function saveBook(manifest, project, audioMap, notes, imageMap) {
  const db = await openDb();
  const id = project && project.id ? project.id : String(Date.now());
  const audioRecords = [];
  let audioBytes = 0;
  if (audioMap) {
    const iterator = audioMap instanceof Map ? audioMap.entries() : Object.entries(audioMap);
    for (const [key, value] of iterator) {
      if (value == null) continue;
      const blob = toAudioBlob(value);
      audioBytes += blob.size;
      audioRecords.push({ id: `${id}:${key}`, bookId: id, key: String(key), blob });
    }
  }
  const imageRecords = [];
  const imageFiles = [];
  let imageBytes = 0;
  if (imageMap) {
    const iterator = imageMap instanceof Map ? imageMap.entries() : Object.entries(imageMap);
    for (const [file, value] of iterator) {
      if (value == null) continue;
      const blob = toImageBlob(value, file);
      imageBytes += blob.size;
      imageFiles.push(String(file));
      imageRecords.push({ id: `${id}:${file}`, bookId: id, file: String(file), blob });
    }
  }
  const document = project && project.document ? project.document : {};
  const safeNotes = {};
  if (notes && typeof notes === 'object') {
    for (const [lang, text] of Object.entries(notes)) {
      if (typeof text === 'string' && text) safeNotes[lang] = text;
    }
  }
  const sizeBytes =
    audioBytes +
    imageBytes +
    utf8Length(JSON.stringify(manifest || {})) +
    utf8Length(JSON.stringify(project || {})) +
    utf8Length(JSON.stringify(safeNotes));

  const book = {
    id,
    title: (manifest && manifest.title) || document.title || '',
    author: (manifest && manifest.author) || document.author || '',
    language: (manifest && manifest.language) || document.language || '',
    translatedLangs:
      manifest && Array.isArray(manifest.translatedLangs) ? manifest.translatedLangs : [],
    manifest,
    project,
    notes: safeNotes,
    imageFiles,
    addedAt: new Date().toISOString(),
    sizeBytes,
  };

  const tx = db.transaction(['books', 'audio', 'images'], 'readwrite');
  const booksStore = tx.objectStore('books');
  const audioStore = tx.objectStore('audio');
  const imagesStore = tx.objectStore('images');
  booksStore.put(book);

  const audioIndex = audioStore.index('bookId');
  const existingKeysRequest = audioIndex.getAllKeys(IDBKeyRange.only(id));
  existingKeysRequest.onsuccess = () => {
    for (const key of existingKeysRequest.result) {
      audioStore.delete(key);
    }
    for (const record of audioRecords) {
      audioStore.put(record);
    }
  };

  const imageIndex = imagesStore.index('bookId');
  const existingImageKeysRequest = imageIndex.getAllKeys(IDBKeyRange.only(id));
  existingImageKeysRequest.onsuccess = () => {
    for (const key of existingImageKeysRequest.result) {
      imagesStore.delete(key);
    }
    for (const record of imageRecords) {
      imagesStore.put(record);
    }
  };

  await transactionDone(tx);
}

export async function listBooks() {
  const db = await openDb();
  const tx = db.transaction('books', 'readonly');
  const books = await requestResult(tx.objectStore('books').getAll());
  books.sort((a, b) => {
    const ta = Date.parse(a.addedAt) || 0;
    const tb = Date.parse(b.addedAt) || 0;
    return tb - ta;
  });
  return books;
}

export async function getBook(id) {
  const db = await openDb();
  const tx = db.transaction('books', 'readonly');
  const book = await requestResult(tx.objectStore('books').get(id));
  return book || null;
}

export async function getAudioBlob(bookId, key) {
  const db = await openDb();
  const tx = db.transaction('audio', 'readonly');
  const record = await requestResult(tx.objectStore('audio').get(`${bookId}:${key}`));
  return record && record.blob ? record.blob : null;
}

export async function getImageBlob(bookId, file) {
  const db = await openDb();
  const tx = db.transaction('images', 'readonly');
  const record = await requestResult(tx.objectStore('images').get(`${bookId}:${file}`));
  return record && record.blob ? record.blob : null;
}

export async function deleteBook(id) {
  const db = await openDb();
  const tx = db.transaction(['books', 'audio', 'images'], 'readwrite');
  const booksStore = tx.objectStore('books');
  const audioStore = tx.objectStore('audio');
  const imagesStore = tx.objectStore('images');
  booksStore.delete(id);

  const audioIndex = audioStore.index('bookId');
  const existingKeysRequest = audioIndex.getAllKeys(IDBKeyRange.only(id));
  existingKeysRequest.onsuccess = () => {
    for (const key of existingKeysRequest.result) {
      audioStore.delete(key);
    }
  };

  const imageIndex = imagesStore.index('bookId');
  const existingImageKeysRequest = imageIndex.getAllKeys(IDBKeyRange.only(id));
  existingImageKeysRequest.onsuccess = () => {
    for (const key of existingImageKeysRequest.result) {
      imagesStore.delete(key);
    }
  };

  await transactionDone(tx);
}
