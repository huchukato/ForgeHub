const REFERRAL = "ioakclrv";

export function withReferral(url: string): string {
  if (!url || !url.includes("console.runpod.io")) return url;
  return url + (url.includes("?") ? "&" : "?") + "ref=" + REFERRAL;
}
