import type os from "node:os";
import { describe, expect, it } from "vitest";
import { lanAddress } from "./lan";

const v4 = (address: string, internal = false) =>
  ({ address, internal, family: "IPv4", netmask: "", mac: "", cidr: null }) as os.NetworkInterfaceInfo;

describe("lanAddress", () => {
  it("prefers the Wi-Fi 192.168 address over virtual adapters", () => {
    expect(
      lanAddress({
        lo: [v4("127.0.0.1", true)],
        "vEthernet (WSL)": [v4("172.20.0.1")],
        docker0: [v4("172.17.0.1")],
        "Wi-Fi": [v4("192.168.1.42")],
        eth1: [v4("10.0.0.5")],
      }),
    ).toBe("192.168.1.42");
  });
  it("returns null when there is no private address", () => {
    expect(lanAddress({ eth0: [v4("192.0.2.2")], lo: [v4("127.0.0.1", true)] })).toBeNull();
  });
});
