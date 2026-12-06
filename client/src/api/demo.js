import axios from "./axios";

// Starts a read-only demo session (no password) and opens the analytics page.
// The server marks the token as demo and rejects every write request made with it.
export async function startDemo() {
  const res = await axios.post("/api/auth/demo");
  localStorage.setItem("token", res.data.token);
  localStorage.setItem("userId", res.data.user._id);
  localStorage.setItem("email", res.data.user.email);
  localStorage.setItem("demo", "1");
  localStorage.setItem("mode", "paper");
  window.location.href = "/analytics";
}

export const isDemo = () => localStorage.getItem("demo") === "1";
