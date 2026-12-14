// 고른 폴더에 상품 사진을 저장합니다. Chrome, Edge에서 폴더를 고를 수 있습니다.
// 폴더 핸들은 이 브라우저에 기억해 두고, 가져오기 때는 그 폴더에 바로 씁니다.

const DB_NAME = 'mb-image-folder';
const STORE = 'handles';
const KEY = 'images';

let folderHandle = null;

function unsupported() {
  return typeof window.showDirectoryPicker !== 'function';
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function persistHandle(handle) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(handle, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // 기억에 실패해도 이번 화면에서는 방금 고른 폴더를 씁니다.
  }
}

export function currentFolderName() {
  return folderHandle?.name || '';
}

export async function restoreImageFolder() {
  if (folderHandle) return currentFolderName();
  let loaded = null;
  try {
    const db = await openDb();
    loaded = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
  } catch {
    loaded = null;
  }
  if (!folderHandle) folderHandle = loaded;
  return currentFolderName();
}

async function allowWrite(handle, interactive) {
  const options = { mode: 'readwrite' };
  try {
    if ((await handle.queryPermission(options)) === 'granted') return true;
    if (!interactive) return false;
    return (await handle.requestPermission(options)) === 'granted';
  } catch {
    return false;
  }
}

// 이번 저장에만 쓰는 폴더입니다. 가져오기 때 기억해 둔 폴더는 바꾸지 않습니다.
export async function pickFolderOnce() {
  if (unsupported()) {
    throw new Error('이 브라우저는 폴더 저장을 지원하지 않습니다. Chrome 또는 Edge에서 열어 주세요.');
  }
  const handle = await window.showDirectoryPicker({
    mode: 'readwrite',
    id: 'mb-export-images',
    startIn: 'downloads'
  });
  if (!(await allowWrite(handle, true))) throw new Error('폴더에 파일을 쓸 권한이 없습니다. 폴더를 다시 골라 주세요.');
  return handle;
}

export async function chooseImageFolder() {
  if (unsupported()) {
    throw new Error('이 브라우저는 폴더 저장을 지원하지 않습니다. Chrome 또는 Edge에서 열어 주세요.');
  }
  const handle = await window.showDirectoryPicker({
    mode: 'readwrite',
    id: 'mb-product-images',
    startIn: 'downloads'
  });
  if (!(await allowWrite(handle, true))) throw new Error('폴더에 파일을 쓸 권한이 없습니다. 폴더를 다시 골라 주세요.');
  folderHandle = handle;
  await persistHandle(handle);
  return handle.name;
}

// 가져오기 버튼을 누른 직후, 페이지를 받기 전에 호출합니다.
// 권한이 있으면 창을 띄우지 않고, 없을 때만 폴더를 고르게 합니다.
export async function ensureImageFolder({ interactive = true } = {}) {
  if (unsupported()) {
    throw new Error('이 브라우저는 폴더 저장을 지원하지 않습니다. Chrome 또는 Edge에서 열어 주세요.');
  }
  if (!folderHandle) {
    if (!interactive) throw new Error('사진 폴더를 먼저 골라 주세요.');
    return chooseImageFolder();
  }
  if (await allowWrite(folderHandle, interactive)) return folderHandle.name;
  if (!interactive) throw new Error('사진 폴더를 다시 골라 주세요.');
  return chooseImageFolder();
}

function safeName(name) {
  const cleaned = String(name || 'image').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80);
  return cleaned || 'image';
}

function dataUrlBytes(src) {
  const match = /^data:([^;,]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(src || ''));
  if (!match) return null;
  const binary = atob(match[2].replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.byteLength ? bytes : null;
}

async function fileBytes(image) {
  if (image.remote) {
    try {
      const response = await fetch(`/api/image?url=${encodeURIComponent(image.remote)}`);
      if (response.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength) return bytes;
      }
    } catch {
      // 원본 주소를 못 받으면 작업실에 받아 둔 사진을 저장합니다.
    }
  }
  const inline = dataUrlBytes(image.src);
  if (inline) return inline;
  if (!image.src) throw new Error('사진 주소가 없습니다.');
  const response = await fetch(image.src);
  if (!response.ok) throw new Error('사진을 받지 못했습니다.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength) throw new Error('사진이 비어 있습니다.');
  return bytes;
}

async function writeFile(dir, name, bytes) {
  const handle = await dir.getFileHandle(name, { create: true });
  let writable;
  try {
    writable = await handle.createWritable();
    await writable.write(new Blob([bytes]));
    await writable.close();
  } catch (error) {
    if (writable) await writable.abort().catch(() => {});
    await handle.remove?.().catch(() => {});
    throw error;
  }
}

// groups: [{ code, images: [{ name, src, remote }] }]
// 파일 이름은 상품코드.jpg, 상품코드_1.jpg 입니다. 고른 폴더에 폴더를 만들지 않고 바로 넣습니다.
export async function saveImageGroups(groups, directory) {
  if (!directory && !folderHandle) await restoreImageFolder();
  const target = directory || folderHandle;
  if (!target) throw new Error('사진 폴더를 먼저 골라 주세요.');
  const ready = groups.filter(group => (group.images || []).some(image => image?.src || image?.remote));
  if (!ready.length) throw new Error('저장할 사진이 없습니다.');

  const jobs = [];
  for (const group of ready) {
    for (const image of group.images || []) {
      if (!image?.src && !image?.remote) continue;
      const name = safeName(image.name);
      try {
        jobs.push({ name, bytes: await fileBytes(image) });
      } catch (error) {
        jobs.push({ name, error: error?.message || '사진을 받지 못했습니다.' });
      }
    }
  }
  if (!jobs.some(job => job.bytes)) throw new Error(jobs.find(job => job.error)?.error || '저장할 사진이 없습니다.');
  if (!(await allowWrite(target, false))) {
    throw new Error('사진 폴더에 쓸 권한이 없습니다. 폴더를 다시 골라 주세요.');
  }

  let saved = 0;
  const errors = [];
  let at = 0;
  for (const group of ready) {
    for (const image of group.images || []) {
      if (!image?.src && !image?.remote) continue;
      const job = jobs[at];
      at += 1;
      if (!job?.bytes) {
        if (job) errors.push(`${job.name}: ${job.error}`);
        continue;
      }
      try {
        await writeFile(target, job.name, job.bytes);
        saved += 1;
      } catch (error) {
        try {
          await writeFile(target, job.name, job.bytes);
          saved += 1;
        } catch (again) {
          errors.push(`${job.name}: ${again?.message || error?.message || '저장 실패'}`);
        }
      }
    }
  }
  if (!saved) throw new Error(errors[0] || '사진을 폴더에 저장하지 못했습니다.');
  return { saved, missed: errors.length, folder: target.name, detail: errors[0] || '' };
}

export function folderSavedText({ saved, missed, folder, detail }) {
  const where = folder ? `「${folder}」 폴더` : '고른 폴더';
  const parts = [`사진 ${saved}장을 ${where}에 저장했습니다.`];
  if (missed) parts.push(`${missed}장은 저장하지 못했습니다.${detail ? ` ${detail}` : ''}`);
  return parts.join(' ');
}
