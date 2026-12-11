const REFERRAL = "ioakclrv";

export function withReferral(url: string): string {
  if (!url || !url.includes("console.runpod.io")) return url;
  // skip_onboarding: users coming from ForgeHub go through the app's own
  // wizard — the Runpod console setup survey is redundant for them.
  return url + (url.includes("?") ? "&" : "?") + "ref=" + REFERRAL + "&skip_onboarding=1";
}
