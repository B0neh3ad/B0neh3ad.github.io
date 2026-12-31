// 서버에 저장소를 두지 않으려고 세션을 암호화해 쿠키에 담는다. 브라우저는 내용을 읽거나 고칠 수 없다.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const rand = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (s) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));

async function key(secret) {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
}
// purpose를 함께 묶어, 로그인 도중의 쿠키를 세션 쿠키로 바꿔 쓰지 못하게 한다
export async function seal(secret, purpose, data, seconds) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), text = enc.encode(JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(purpose) }, await key(secret), text));
  return `${b64(iv)}.${b64(ct)}`;
}
export async function unseal(secret, purpose, value) {
  const k = await key(secret); // 설정 오류는 '로그인 안 됨'으로 숨기지 않는다
  try {
    const [iv, ct] = value.split(".").map(unb64);
    const d = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(purpose) }, k, ct)));
    return d.exp > Date.now() ? d : null;
  } catch { return null; }
}
