export const webOrigin = new URL(process.env.WEB_ORIGIN ?? "http://127.0.0.1:3000").origin;
export const production = process.env.NODE_ENV === "production";

if (production && !webOrigin.startsWith("https://")) {
  throw new Error("WEB_ORIGIN must use HTTPS in production");
}
