import { DomainError } from "@/lib/api/errors";

// Ranges that are not an address on the public internet (RFC 6890), as [first address, prefix length].
const reservedIpv4Ranges: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // Carrier-grade NAT, also used for metadata by some clouds.
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // Link-local: the cloud metadata endpoint is 169.254.169.254.
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24], // Documentation, with the next two /24.
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // Benchmarking.
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // Multicast.
  ["240.0.0.0", 4], // Reserved, broadcast included.
];

const toNumber = (address: string) => address.split(".").reduce((total, octet) => total * 256 + Number(octet), 0);

function isReservedIpv4(address: string): boolean {
  const value = toNumber(address);
  return reservedIpv4Ranges.some(([first, prefix]) => {
    const size = 2 ** (32 - prefix);
    return Math.floor(value / size) === Math.floor(toNumber(first) / size);
  });
}

/**
 * The IPv4 address a host stands for, or null for a name. `new URL()` has already rewritten the decimal,
 * hexadecimal, octal and short forms (2130706433, 0x7f000001, 127.1) as four decimal numbers. A name that
 * starts with a whole address, such as 10.0.0.1.nip.io, counts as that address: those services resolve to it.
 */
function leadingIpv4(host: string): string | null {
  return /^(\d{1,3}(?:\.\d{1,3}){3})(?:\.|$)/.exec(host)?.[1] ?? null;
}

// Only global unicast (2000::/3) is public. Listing what is allowed, and not what is private, also closes
// the forms that carry an IPv4 address inside, such as NAT64. Four blocks in there are not public either:
// 6to4 (2002::/16), which carries one too, 2001::/23, set aside for protocols such as Teredo, and the two
// for documentation (2001:db8::/32 and 3fff::/20).
const reservedIpv6 = /^(2002:|2001:(:|[0-9a-f]{1,2}:|1[0-9a-f]{2}:|db8:)|3fff:(:|[0-9a-f]{1,3}:))/i;
const isPublicIpv6 = (host: string) => /^[23][0-9a-f]{3}:/i.test(host) && !reservedIpv6.test(host);

function stripIpv6Brackets(hostname: string) {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

/**
 * The IPv4 address inside an IPv4-mapped IPv6 one, or null. `new URL()` rewrites [::ffff:127.0.0.1] as
 * ::ffff:7f00:1, so the dotted form never reaches us and has to be rebuilt from the last two groups.
 */
function mappedIpv4(host: string): string | null {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
  if (!match) {
    return null;
  }

  const [high, low] = [parseInt(match[1], 16), parseInt(match[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/** This machine by name, or an address that is not on the public internet. */
function isPrivateHost(hostname: string): boolean {
  const ipv4 = leadingIpv4(hostname);
  return hostname === "localhost" || hostname.endsWith(".localhost") || (ipv4 !== null && isReservedIpv4(ipv4));
}

function isPrivateIpv6(hostname: string): boolean {
  if (!hostname.includes(":")) {
    return false;
  }

  const mapped = mappedIpv4(hostname);
  return mapped ? isReservedIpv4(mapped) : !isPublicIpv6(hostname);
}

/**
 * Checks the address as written. It does not resolve names, so a public name that points to a private
 * address passes: whatever downloads the source one day has to check the resolved address as well.
 */
export function assertSafeSourceUrl(input: string, allowlist: string[] = []) {
  const parsed = new URL(input);
  // A trailing dot is the same host ("localhost." is localhost).
  const hostname = stripIpv6Brackets(parsed.hostname.toLowerCase()).replace(/\.$/, "");

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new DomainError("Only HTTP and HTTPS URLs are allowed.");
  }

  if (isPrivateHost(hostname)) {
    throw new DomainError("Private or loopback hosts are blocked.");
  }

  if (isPrivateIpv6(hostname)) {
    throw new DomainError("Private or loopback IPv6 hosts are blocked.");
  }

  if (allowlist.length > 0 && !allowlist.includes(hostname)) {
    throw new DomainError("Source host is outside the configured allowlist.");
  }

  return parsed;
}
