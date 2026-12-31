// 올리기 전에 이미지를 줄이고, 사진에 든 촬영 위치 같은 정보를 지운다(다시 그리면 사라진다).
const MAX = 2000;
const has = (bytes, word) => { const s = new TextDecoder("latin1").decode(bytes); return s.includes(word); };

export async function prepareImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const animated = file.type === "image/gif" || (file.type === "image/webp" && has(bytes.subarray(0, 64), "ANIM")) || (file.type === "image/png" && has(bytes.subarray(0, 4096), "acTL"));
  if (animated) { if (file.size > 10 << 20) throw new Error("움직이는 이미지는 10MB까지 넣을 수 있습니다"); return file; }
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("이미지를 읽지 못했습니다"); } // 사진의 회전 정보는 여기서 반영된다
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const out = await new Promise((ok) => c.toBlob(ok, file.type, 0.9));
  if (!out) throw new Error("이미지를 처리하지 못했습니다");
  const clean = file.type === "image/png" && !["eXIf", "XML:com.adobe.xmp", "Raw profile"].some((w) => has(bytes, w));
  if (clean && k === 1 && out.size >= file.size) return file; // 지울 정보가 없고 원본이 더 작은 스크린샷
  if (out.size > 10 << 20) throw new Error("이미지가 너무 큽니다");
  return out;
}
