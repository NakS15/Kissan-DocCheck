import type { DocumentType } from "@/lib/schemas/documents";

const DATABASE_NAME = "doccheck-offline-uploads";
const STORE_NAME = "uploads";
const DATABASE_VERSION = 1;

export type PendingUpload = {
  id: string;
  caseId: string;
  documentType: DocumentType;
  image: Blob;
  queuedAt: string;
};

type StoredUpload = Omit<PendingUpload, "image"> & {
  encryptedImage: ArrayBuffer;
  iv: ArrayBuffer;
  encryptionKey: CryptoKey;
};

export async function encryptQueuedImage(image: Blob): Promise<Pick<StoredUpload, "encryptedImage" | "iv" | "encryptionKey">> {
  const encryptionKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const encryptedImage = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, encryptionKey, await image.arrayBuffer());
  return { encryptedImage, iv: iv.buffer, encryptionKey };
}

export async function decryptQueuedImage(upload: StoredUpload): Promise<Blob> {
  const image = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(upload.iv) },
    upload.encryptionKey,
    upload.encryptedImage,
  );
  return new Blob([image], { type: "image/jpeg" });
}

function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the offline upload queue."));
  });
}

export async function enqueueUpload(
  caseId: string,
  documentType: DocumentType,
  image: Blob,
): Promise<void> {
  const database = await openQueue();
  try {
    const encrypted = await encryptQueuedImage(image);
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).add({
        id: crypto.randomUUID(),
        caseId,
        documentType,
        queuedAt: new Date().toISOString(),
        ...encrypted,
      } satisfies StoredUpload);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not queue the upload."));
      transaction.onabort = () => reject(transaction.error ?? new Error("The upload queue transaction was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function listQueuedUploads(): Promise<PendingUpload[]> {
  const database = await openQueue();
  try {
    const stored = await new Promise<StoredUpload[]>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as StoredUpload[]);
      request.onerror = () => reject(request.error ?? new Error("Could not read the offline upload queue."));
    });
    return await Promise.all(stored.map(async (upload) => ({
      id: upload.id,
      caseId: upload.caseId,
      documentType: upload.documentType,
      queuedAt: upload.queuedAt,
      image: await decryptQueuedImage(upload),
    })));
  } finally {
    database.close();
  }
}

export async function removeQueuedUpload(id: string): Promise<void> {
  const database = await openQueue();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not update the offline upload queue."));
      transaction.onabort = () => reject(transaction.error ?? new Error("The upload queue transaction was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function syncQueuedUploads(): Promise<number> {
  const queued = await listQueuedUploads();
  let uploaded = 0;

  for (const item of queued) {
    const form = new FormData();
    form.append("type", item.documentType);
    form.append("file", item.image, "masked-document.jpg");

    let response: Response;
    try {
      response = await fetch(`/api/cases/${encodeURIComponent(item.caseId)}/documents`, {
        method: "POST",
        body: form,
      });
    } catch (error) {
      throw new Error("A queued upload could not reach the server.", { cause: error });
    }

    if (!response.ok) {
      throw new Error(`A queued upload was rejected with status ${response.status}.`);
    }
    await removeQueuedUpload(item.id);
    uploaded++;
  }

  return uploaded;
}
