import type { PhotoId } from "./catalog";

export interface PickedPhoto {
  uri: string;
  width: number;
  height: number;
}

export interface SavedPhoto {
  name: string;
  tone: PhotoId;
}
