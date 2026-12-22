import { useState } from "react";
import { ImagePlus, X } from "lucide-react";

async function compress(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    for (const quality of [0.83, 0.68, 0.48]) {
      const result = c.toDataURL("image/jpeg", quality).split(",")[1];
      if (result && result.length < 900000) return result;
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}

export function Photos({
  existing = 0,
  limit = 3,
}: {
  limit?: number;
  existing?: number;
}) {
  const [photos, set] = useState<string[]>([]);
  const [busy, start] = useState(false);
  const [error, warn] = useState("");
  return (
    <div>
      <label className="upload">
        <ImagePlus size={20} />
        {busy
          ? "Preparing photos…"
          : existing
            ? "Replace photos"
            : "Add photos"}{" "}
        · {photos.length}/{limit}
        <input
          aria-label="Product photos"
          type="file"
          disabled={busy}
          multiple={limit > 1}
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            warn("");
            if (files.length + photos.length > limit) {
              warn("Choose up to " + limit + " photos.");
              return;
            }
            start(true);
            try {
              const next = [...photos];
              for (const file of files) next.push(await compress(file));
              set(next);
            } catch {
              warn("Choose a JPG, PNG or WebP up to 12 MB each.");
            } finally {
              start(false);
            }
          }}
        />
      </label>
      {busy && <input type="hidden" name="processing" value="1" />}
      {existing > 0 && !photos.length && (
        <label className="remove">
          <input type="checkbox" name="remove" />
          Remove existing photos
        </label>
      )}
      {error && (
        <small role="alert" className="error">
          {error}
        </small>
      )}
      <div className="thumbs">
        {photos.map((src, i) => (
          <button
            type="button"
            key={i}
            aria-label={"Remove photo " + (i + 1)}
            onClick={() => set(photos.filter((_, j) => i !== j))}
            disabled={busy}
          >
            <input type="hidden" name="photos" value={src} />
            <img src={"data:image/jpeg;base64," + src} alt="Preview" />
            <X size={16} />
          </button>
        ))}
      </div>
    </div>
  );
}
export function Gallery({ path, count }: { path: string; count: number }) {
  const [index, select] = useState(1);
  const url = (i: number) => "/api/" + path + "/photos/" + i;
  if (!count) return null;
  return (
    <div className="gallery">
      <a href={url(index)} target="_blank" rel="noreferrer">
        <img src={url(index)} alt={"Product photo " + index} />
      </a>
      {count > 1 && (
        <div className="thumbs">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={index === i + 1}
              onClick={() => select(i + 1)}
            >
              <img src={url(i + 1)} alt={"Show photo " + (i + 1)} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
