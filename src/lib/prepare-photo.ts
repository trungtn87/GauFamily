import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE, THUMB_EDGE, stripWebpMetadata } from "./photo-webp";

export async function preparePhoto(file: File) {
  if (!file.size || file.size > PHOTO_MAX_BYTES) throw new Error("Chọn ảnh tối đa 20 MiB.");
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  async function encode(edge: number) {
    const scale = Math.min(1, edge / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Trình duyệt không thể xử lý ảnh.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (blob?.type !== "image/webp") throw new Error("Trình duyệt không hỗ trợ xuất ảnh WebP.");
    return new Blob([stripWebpMetadata(await blob.arrayBuffer())], { type: "image/webp" });
  }
  try {
    return { image: await encode(PHOTO_MAX_EDGE), thumb: await encode(THUMB_EDGE) };
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}
