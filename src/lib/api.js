// Tiny API helper: base URL, auth header, JSON errors.
//
//   Laptop      VITE_API_URL empty (in .env.local)  → relative URLs, Vite's dev proxy forwards to localhost:5001
//   Production  VITE_API_URL=https://<your-service>.onrender.com   (set in Vercel → Settings → Environment Variables)
//
// Vite bakes VITE_* values in at BUILD time, so after changing it on Vercel you must redeploy.
export const API_URL = (import.meta.env.VITE_API_URL || "").trim().replace(/\/$/, "");
export const API_MISSING_IN_PROD = import.meta.env.PROD && !API_URL;
if (API_MISSING_IN_PROD) {
  console.warn("[7books] VITE_API_URL is empty in this production build — API calls will go to this site itself and fail. Set it to your backend URL and redeploy.");
}

export function friendlyNetworkError(err) {
  if (err?.message !== "Failed to fetch") return err?.message || "Something went wrong";
  return API_MISSING_IN_PROD
    ? "This deployment doesn’t know where the backend is (VITE_API_URL is empty). Set it in your hosting dashboard and redeploy."
    : "Can’t reach the server. If it’s on Render’s free plan it may be waking up — try again in a few seconds.";
}

export const getToken = () => localStorage.getItem("7books_token");
export const isLoggedIn = () => Boolean(getToken());

export function assetUrl(rel) {
  return rel ? `${API_URL}/${rel.replace(/^\//, "")}` : null;
}

export async function api(path, { method = "GET", body, headers = {}, form, signal } = {}) {
  const h = { ...headers };
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API_URL}${path}`, { method, headers: h, body: payload, signal });
  if (res.status === 204) return null;
  const isJson = (res.headers.get("content-type") || "").includes("json");
  const data = isJson ? await res.json().catch(() => ({})) : null;
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
