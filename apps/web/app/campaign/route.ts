import art from "./art";
export const dynamic = "force-static";
export function GET() {
  return new Response(Buffer.from(art.split(",")[1], "base64"), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
