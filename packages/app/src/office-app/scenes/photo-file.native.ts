import { AlphaType, ColorType, Skia } from "@shopify/react-native-skia";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { PickedPhoto, SavedPhoto } from "./photo-file.types";
import { fitPhoto, photoTone } from "./photo-tone";

const SAMPLE = 32;

const place = (name: string) => new File(Paths.document, `${name}.jpg`);

/** Bản đã xoay đúng chiều và thu nhỏ, nằm trong bộ nhớ tạm. */
async function shrink(picked: PickedPhoto): Promise<File> {
  const context = ImageManipulator.manipulate(picked.uri);
  const size = fitPhoto(picked.width, picked.height);
  // Chỉ đặt một cạnh để ảnh không bị méo khi bộ chọn ảnh báo nhầm chiều.
  if (size.width < picked.width) {
    context.resize(size.width >= size.height ? { width: size.width } : { height: size.height });
  }
  const image = await context.renderAsync();
  try {
    const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    return new File(uri);
  } finally {
    image.release();
    context.release();
  }
}

async function sample(uri: string): Promise<ArrayLike<number>> {
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  const surface = Skia.Surface.Make(SAMPLE, SAMPLE);
  if (!image || !surface) throw new Error("Could not read the photo");
  const canvas = surface.getCanvas();
  canvas.scale(SAMPLE / image.width(), SAMPLE / image.height());
  canvas.drawImage(image, 0, 0);
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: SAMPLE,
    height: SAMPLE,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  return pixels ?? [];
}

export async function savePhoto(name: string, picked: PickedPhoto): Promise<SavedPhoto> {
  const small = await shrink(picked);
  try {
    const tone = photoTone(await sample(small.uri));
    await small.copy(place(name));
    return { name, tone };
  } finally {
    if (small.exists) small.delete();
  }
}

export async function loadPhoto(name: string): Promise<string | null> {
  const file = place(name);
  return file.exists ? file.uri : null;
}

export async function removePhoto(name: string): Promise<void> {
  const file = place(name);
  if (file.exists) file.delete();
}

export function releasePhoto(_uri: string): void {}
