import os from "node:os";

/** Adapter names that are never the Wi-Fi/Ethernet a phone can reach. */
const VIRTUAL = /vethernet|vmnet|virtualbox|vbox|docker|^br-|^veth|wsl|hyper-v|zerotier|tailscale|utun|loopback/i;

function rank(ip: string) {
  if (ip.startsWith("192.168.")) return 0;
  if (ip.startsWith("10.")) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 9; // not a private address: don't offer it
}

/** The laptop's most likely Wi-Fi/LAN IPv4 address, or null. */
export function lanAddress(interfaces = os.networkInterfaces()): string | null {
  const found: string[] = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal && rank(a.address) < 9) found.push(a.address);
    }
  }
  found.sort((a, b) => rank(a) - rank(b));
  return found[0] ?? null;
}
