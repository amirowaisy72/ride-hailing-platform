// Phone photos are 4-12 MB. On mobile data that took longer than the
// request timeout, so documents failed to upload. 1600 px is plenty to
// read a CNIC or a number plate and comes out around 300 KB.
const MAX_SIDE = 1600;
const QUALITY = 0.82;
const SMALL_ENOUGH_BYTES = 500 * 1024;

// Always resolves: if the photo cannot be processed, the original is used
// and the server decides.
export async function compressImage(file) {
    if (!file?.type?.startsWith("image/") || file.size <= SMALL_ENOUGH_BYTES) {
        return file;
    }

    let bitmap;
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", QUALITY)
        );
        if (!blob || blob.size >= file.size) return file;

        return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", {
            type: "image/jpeg",
        });
    } catch {
        return file;
    } finally {
        bitmap?.close?.();
    }
}
