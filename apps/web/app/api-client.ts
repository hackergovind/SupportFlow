export const api = "/api/v1";
export const roles = { OWNER: "Owner", ADMIN: "Admin", AGENT: "Agent" } as const;
export type Role = keyof typeof roles;
export type Workspace = { id: string; name: string; role: Role };

export async function requestApi<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(api + path, { cache: "no-store", ...options });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(typeof detail?.message === "string" ? detail.message : "Could not complete the request.");
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function jsonRequest(method: string, data: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}
