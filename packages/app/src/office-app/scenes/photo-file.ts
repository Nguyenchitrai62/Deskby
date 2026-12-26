import type { SavedPhoto, PickedPhoto } from "./photo-file.types";
import { fitPhoto, photoTone } from "./photo-tone";

const DATABASE = "office-photo";
const STORE = "photos";
const SAMPLE = 32;

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.addEventListener("upgradeneeded", () => request.result.createObjectStore(STORE));
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  }).catch((error: unknown) => {
    database = null;
    throw error;
  });
  return database;
}

async function run<Result>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<Result>,
): Promise<Result> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    transaction.addEventListener("complete", () => resolve(request.result));
    transaction.addEventListener("error", () => reject(transaction.error));
    transaction.addEventListener("abort", () => reject(transaction.error));
  });
}

function paint(image: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: width === SAMPLE });
  if (!context) throw new Error("Canvas is not available");
  // Ảnh nền trong suốt lưu sang JPEG sẽ thành đen, nên lót trắng.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** Thu nhỏ rồi cất ảnh trong trình duyệt hoặc app máy tính. */
export async function savePhoto(name: string, picked: PickedPhoto): Promise<SavedPhoto> {
  const image = new Image();
  image.src = picked.uri;
  await image.decode();
  const size = fitPhoto(image.naturalWidth, image.naturalHeight);
  const large = paint(image, size.width, size.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    large.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new Error("Could not encode the photo");
  const sample = paint(image, SAMPLE, SAMPLE).getContext("2d")?.getImageData(0, 0, SAMPLE, SAMPLE);
  await run("readwrite", (store) => store.put(blob, name));
  return { name, tone: photoTone(sample?.data ?? []) };
}

/** Đường dẫn để vẽ, null khi ảnh không còn. */
export async function loadPhoto(name: string): Promise<string | null> {
  const blob: unknown = await run("readonly", (store) => store.get(name));
  return blob instanceof Blob ? URL.createObjectURL(blob) : null;
}

export async function removePhoto(name: string): Promise<void> {
  await run("readwrite", (store) => store.delete(name));
}

export function releasePhoto(uri: string): void {
  URL.revokeObjectURL(uri);
}
