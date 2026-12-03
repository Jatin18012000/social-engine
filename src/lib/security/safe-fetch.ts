// SSRF protection for user-supplied hosts (Mastodon instance, Bluesky PDS).
// Every DNS answer is checked at connect time, so DNS rebinding can't reach internal addresses.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKED.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (v === 6) {
    const a = ip.toLowerCase();
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return (
      a === "::" || a === "::1" ||
      a.startsWith("fc") || a.startsWith("fd") || // unique local
      /^fe[89ab]/.test(a) || // link local
      a.startsWith("ff") || // multicast
      a.startsWith("64:ff9b:") || a.startsWith("2001:db8") || a.startsWith("100::")
    );
  }
  return true; // not an IP at all: refuse
}

const allowPrivate = () => process.env.UNSAFE_ALLOW_PRIVATE_NETWORK === "true";

const agent = new Agent({
  connect: {
    lookup(hostname, options, cb) {
      dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return cb(err, "", 4);
        const list = addresses as unknown as LookupAddress[];
        const bad = !allowPrivate() && list.find((a) => isPrivateAddress(a.address));
        if (bad) return cb(new Error(`Blocked request to private address ${bad.address}`), "", 4);
        if ((options as { all?: boolean }).all) return (cb as (e: null, a: LookupAddress[]) => void)(null, list);
        cb(null, list[0].address, list[0].family);
      });
    },
  },
  headersTimeout: 15_000,
  bodyTimeout: 15_000,
});

/** Validate and normalize a user-supplied server URL (https only, no credentials/ports tricks). */
export function normalizePublicServer(input: string): string {
  const raw = input.trim().slice(0, 300);
  const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
  if (u.protocol !== "https:" && !(allowPrivate() && u.protocol === "http:")) {
    throw new Error("Server URL must use https");
  }
  if (u.username || u.password) throw new Error("Server URL must not contain credentials");
  if (u.port && u.port !== "443" && !allowPrivate()) throw new Error("Custom ports are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isPrivateAddress(host) && !allowPrivate()) throw new Error("Private addresses are not allowed");
  if (!isIP(host) && !host.includes(".") && !allowPrivate()) throw new Error("Enter a full domain name");
  return u.origin;
}

/** fetch() for user-supplied hosts: private networks blocked, no redirects, 15 s timeout. */
export async function publicFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await undiciFetch(url, {
    ...(init as object),
    dispatcher: agent,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  } as Parameters<typeof undiciFetch>[1]);
  return res as unknown as Response;
}
