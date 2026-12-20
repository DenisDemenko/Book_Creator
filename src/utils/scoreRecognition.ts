import { auth } from "./firebase";
export async function recognize(
  file: File,
  signal: AbortSignal,
  status: (s: string) => void,
) {
  const user = auth.currentUser;
  if (!user) throw Error("Увійдіть у Fusion Lab для розпізнавання.");
  const root = "https://api.fusionlab.in.ua/yamaha/score/jobs/";
  const form = new FormData();
  form.set("file", file);
  form.set("filename", file.name);
  if (/\.pdf$/i.test(file.name)) form.set("page", "all");
  async function request(path: string, body?: FormData) {
    if (auth.currentUser !== user) throw Error("Акаунт змінено.");
    const r = await fetch(root + path, {
      method: body ? "POST" : "GET",
      body,
      signal,
      cache: "no-store",
      headers: { Authorization: "Bearer " + (await user!.getIdToken()) },
    });
    const data = await r.json().catch(() => null);
    if (!r.ok)
      throw Error(data?.message || "Сервіс розпізнавання недоступний.");
    return data;
  }
  const id = crypto.randomUUID();
  const job = await request(id + "?reuse=1", form);
  const key = encodeURIComponent(job?.id || id);
  while (!signal.aborted) {
    const data = await request(key);
    if (data?.status === "failed") throw Error(data.message);
    if (data?.status === "complete") {
      return Uint8Array.from(atob(data.result.midiBase64), (c) =>
        c.charCodeAt(0),
      ).buffer;
    }
    status("Розпізнаємо ноти… " + (data?.page ? "Сторінка " + data.page : ""));
    await new Promise((r) => setTimeout(r, 1800));
  }
  throw Error("Скасовано");
}
