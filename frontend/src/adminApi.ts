
const API = "/api";

export async function adminFetch(
  endpoint: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = sessionStorage.getItem(
    "civicpulse_admin_token"
  );

  if (!token) {
    throw new Error(
      "Admin session expired. Please log in again."
    );
  }

  const headers = new Headers(options.headers);

  headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    sessionStorage.removeItem(
      "civicpulse_admin_token"
    );

    throw new Error(
      "Your session has expired. Please log in again."
    );
  }

  if (response.status === 403) {
    throw new Error(
      "You do not have permission to access this data."
    );
  }

  return response;
}

