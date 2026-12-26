const DB_NAME = "vectora-offline";
const STORE_NAME = "outbox";
let pageSessionId: string | null = null;

export interface OfflineOutboxItem {
  id: string;
  sessionId: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function getOfflineSessionId(): string {
  if (!pageSessionId) pageSessionId = crypto.randomUUID();
  return pageSessionId;
}

export async function hashOfflineBody(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function putOfflineOutboxItem(item: OfflineOutboxItem): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, "readwrite");
  await requestToPromise(tx.objectStore(STORE_NAME).put(item));
  db.close();
}

export async function deleteOfflineOutboxItem(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, "readwrite");
  await requestToPromise(tx.objectStore(STORE_NAME).delete(id));
  db.close();
}

export async function listOfflineOutboxItems(): Promise<OfflineOutboxItem[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, "readonly");
  const items = await requestToPromise(tx.objectStore(STORE_NAME).getAll());
  db.close();
  return (items || []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function clearOfflineOutbox(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, "readwrite");
  await requestToPromise(tx.objectStore(STORE_NAME).clear());
  db.close();
}

export function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBuffer(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
