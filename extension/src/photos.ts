// Prepares card photos for reading.

const LONGEST_SIDE = 2000; // enough to read handwriting, but quick to send

/** Make a photo smaller and return it as base64 text. This also drops its GPS location. */
export async function shrink(file: File): Promise<string> {
  const photo = await createImageBitmap(file).catch(() => {
    throw new Error(`I cannot open "${file.name}". Please choose a JPG or PNG photo.`);
  });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(photo.width, photo.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(photo.width * scale);
  canvas.height = Math.round(photo.height * scale);
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "white"; // a see-through PNG would turn black
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(photo, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}
