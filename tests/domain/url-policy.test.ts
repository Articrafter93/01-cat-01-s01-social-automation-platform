import { describe, expect, it } from "vitest";
import { assertSafeSourceUrl } from "@/lib/security/url-policy";

describe("assertSafeSourceUrl", () => {
  it("accepts a public https url", () => {
    expect(() => assertSafeSourceUrl("https://example.com/article")).not.toThrow();
  });

  it("blocks localhost", () => {
    expect(() => assertSafeSourceUrl("http://localhost:3000")).toThrow(/blocked/i);
  });

  it("enforces allowlists when provided", () => {
    expect(() => assertSafeSourceUrl("https://example.com/article", ["news.example.com"])).toThrow(/allowlist/i);
  });

  it("blocks the cloud metadata endpoint (169.254.169.254)", () => {
    expect(() => assertSafeSourceUrl("http://169.254.169.254/latest/meta-data/")).toThrow(/blocked/i);
  });

  it("blocks 0.0.0.0", () => {
    expect(() => assertSafeSourceUrl("http://0.0.0.0/")).toThrow(/blocked/i);
  });

  it("blocks IPv6 loopback", () => {
    expect(() => assertSafeSourceUrl("http://[::1]/")).toThrow(/blocked/i);
  });

  it("blocks IPv6 unique-local ranges", () => {
    expect(() => assertSafeSourceUrl("http://[fd00::1]/")).toThrow(/blocked/i);
  });

  it("blocks decimal-encoded loopback (2130706433 == 127.0.0.1)", () => {
    expect(() => assertSafeSourceUrl("http://2130706433/")).toThrow(/blocked/i);
  });

  it("blocks hex-encoded IP hosts", () => {
    expect(() => assertSafeSourceUrl("http://0x7f000001/")).toThrow(/blocked/i);
  });

  it("blocks private IPv4 addresses mapped into IPv6, however they are written", () => {
    for (const host of ["[::ffff:127.0.0.1]", "[::ffff:169.254.169.254]", "[::ffff:a00:1]"]) {
      expect(() => assertSafeSourceUrl(`http://${host}/`), host).toThrow(/blocked/i);
    }
    expect(() => assertSafeSourceUrl("http://[::ffff:8.8.8.8]/")).not.toThrow();
  });

  it("accepts only public IPv6 addresses, whatever they carry inside", () => {
    // Compatible, NAT64, 6to4 and Teredo forms can all hide a private IPv4 address.
    for (const host of ["[::127.0.0.1]", "[64:ff9b::a9fe:a9fe]", "[2002:7f00:1::]", "[2001:0:7f00:1::]", "[fe80::1]", "[ff02::1]"]) {
      expect(() => assertSafeSourceUrl(`http://${host}/`), host).toThrow(/blocked/i);
    }
    expect(() => assertSafeSourceUrl("http://[2606:4700:4700::1111]/")).not.toThrow();
  });

  it("blocks the reserved blocks inside the public IPv6 range, and accepts the addresses next to them", () => {
    for (const host of ["2001::1", "2001:2::1", "2001:1ff::1", "2001:db8::1", "3fff::1", "3fff:fff::1"]) {
      expect(() => assertSafeSourceUrl(`http://[${host}]/`), host).toThrow(/blocked/i);
    }
    for (const host of ["2001:200::1", "2001:db9::1", "2001:4860:4860::8888", "3fff:1000::1", "3ffe::1"]) {
      expect(() => assertSafeSourceUrl(`http://[${host}]/`), host).not.toThrow();
    }
  });

  it("blocks localhost with a trailing dot or a subdomain, and the shared NAT range", () => {
    for (const host of ["localhost.", "app.localhost", "127.0.0.1.", "100.64.0.1"]) {
      expect(() => assertSafeSourceUrl(`http://${host}/`), host).toThrow(/blocked/i);
    }
  });

  it("blocks a private address however it is written, and as the start of a name that resolves to it", () => {
    for (const host of ["127.1", "0177.0.0.1", "0x7f.1", "0xa9fea9fe", "10.0.0.1.nip.io"]) {
      expect(() => assertSafeSourceUrl(`http://${host}/`), host).toThrow(/blocked/i);
    }
  });

  it("blocks both ends of every reserved range, and accepts the addresses next to them", () => {
    // [address before, first, last, address after]. The first range has nothing before it; the last two
    // are next to each other and end the address space.
    const edges = [
      ["1.1.1.1", "0.0.0.0", "0.255.255.255", "1.0.0.0"],
      ["9.255.255.255", "10.0.0.0", "10.255.255.255", "11.0.0.0"],
      ["100.63.255.255", "100.64.0.0", "100.127.255.255", "100.128.0.0"],
      ["126.255.255.255", "127.0.0.0", "127.255.255.255", "128.0.0.0"],
      ["169.253.255.255", "169.254.0.0", "169.254.255.255", "169.255.0.0"],
      ["172.15.255.255", "172.16.0.0", "172.31.255.255", "172.32.0.0"],
      ["191.255.255.255", "192.0.0.0", "192.0.0.255", "192.0.1.0"],
      ["192.0.1.255", "192.0.2.0", "192.0.2.255", "192.0.3.0"],
      ["192.167.255.255", "192.168.0.0", "192.168.255.255", "192.169.0.0"],
      ["198.17.255.255", "198.18.0.0", "198.19.255.255", "198.20.0.0"],
      ["198.51.99.255", "198.51.100.0", "198.51.100.255", "198.51.101.0"],
      ["203.0.112.255", "203.0.113.0", "203.0.113.255", "203.0.114.0"],
      ["223.255.255.255", "224.0.0.0", "239.255.255.255", "1.1.1.1"],
      ["223.255.255.255", "240.0.0.0", "255.255.255.255", "1.1.1.1"],
    ];
    for (const [before, first, last, after] of edges) {
      for (const host of [first, last]) expect(() => assertSafeSourceUrl(`http://${host}/`), host).toThrow(/blocked/i);
      for (const host of [before, after]) expect(() => assertSafeSourceUrl(`http://${host}/`), host).not.toThrow();
    }
  });

  it("accepts names that only look like a number", () => {
    for (const host of ["007.com", "0x0.st", "10.example.com", "127.example.com"]) {
      expect(() => assertSafeSourceUrl(`https://${host}/`), host).not.toThrow();
    }
  });

  it("rejects non-http(s) protocols", () => {
    expect(() => assertSafeSourceUrl("ftp://example.com/file")).toThrow(/HTTP/i);
  });
});
