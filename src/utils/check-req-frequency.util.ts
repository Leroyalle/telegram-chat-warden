export function checkReqFrequency(lastReqAt: number, interval: number = 2000): boolean {
  return Date.now() - lastReqAt < interval;
}
