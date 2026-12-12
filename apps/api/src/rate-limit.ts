import { HttpException } from "@nestjs/common";

const windows = new Map<string, number>();
let minute = 0;

export function limitRoute(key: string, limit: number) {
  const current = Math.floor(Date.now() / 60_000);
  if (current !== minute) {
    windows.clear();
    minute = current;
  }
  const count = windows.get(key) ?? 0;
  if (count >= limit) throw new HttpException("Too many requests. Try again in a minute.", 429);
  windows.set(key, count + 1);
}
