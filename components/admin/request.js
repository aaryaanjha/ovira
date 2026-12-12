// Reads an API response. Hosting platforms answer some failures (an upload over the request size
// limit, a gateway timeout) with HTML or plain text, so a body that is not JSON still produces a
// clear message instead of a JSON parse error.
export async function readResult(response, fallback = "The request failed. Try again.") {
  let result = null;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || !result) {
    if (response.status === 413) throw new Error("The file or content is too large to send. Use a smaller file and try again.");
    throw new Error(result?.error || fallback);
  }
  return result;
}

export async function request(resource, method = "GET", data, signal) {
  const response = await fetch("/api/admin/" + resource, {
    method, cache: "no-store", signal,
    headers: data === undefined ? undefined : { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  return (await readResult(response)).data;
}
