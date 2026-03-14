import { beforeEach, describe, expect, it, vi } from "vitest";

const { uqrEncode, networkInterfaces } = vi.hoisted(() => ({
  uqrEncode: vi.fn(),
  networkInterfaces: vi.fn(),
}));

vi.mock("os", () => ({
  default: { networkInterfaces },
  networkInterfaces,
}));

vi.mock("uqr", () => ({
  encode: uqrEncode,
}));

import { getLocalNetworkUrls, printQRCodes, renderQR } from "../src/utils";

// Build a fake uqr result: data[row][col] = all dark when dark=true.
function fakeUqr(size: number, dark = true) {
  const row = Array.from<boolean>({ length: size }).fill(dark);
  return {
    size,
    version: 1,
    maskPattern: 0,
    data: Array.from<boolean[]>({ length: size }).fill(row),
  };
}

describe("getLocalNetworkUrls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns sorted reachable IPv4 LAN URLs with protocol and path", () => {
    networkInterfaces.mockReturnValue({
      en0: [
        { family: "IPv4", internal: false, address: "192.168.0.15" },
        { family: "IPv4", internal: false, address: "10.0.0.8" },
        { family: "IPv4", internal: false, address: "169.254.10.2" },
        { family: "IPv6", internal: false, address: "fe80::1" },
      ],
      lo0: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
      bridge0: [{ family: "IPv4", internal: false, address: "10.0.0.8" }],
    });

    expect(
      getLocalNetworkUrls(3000, { path: "preview", protocol: "https" }),
    ).toEqual([
      "https://10.0.0.8:3000/preview",
      "https://192.168.0.15:3000/preview",
    ]);
  });
});

describe("renderQR", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("produces compact half-block output of correct height (MARGIN=0)", () => {
    const size = 21;
    uqrEncode.mockReturnValue(fakeUqr(size));
    const output = renderQR("http://example.com");
    const lines = output.split("\n");
    // blank + ceil(size/2) data rows + blank
    const expected = 2 + Math.ceil(size / 2);
    expect(lines).toHaveLength(expected);
  });

  it("dark cells produce half-block characters", () => {
    const size = 1;
    uqrEncode.mockReturnValue(fakeUqr(size, true));
    const output = renderQR("http://example.com");
    const lines = output.split("\n");
    // MARGIN=0: index 0 blank, index 1 data row; 1x1 matrix => ▀ (U+2580) or █
    const dataLine = lines[1]!;
    expect(dataLine).toMatch(/[\u2580\u2584\u2588]/);
  });
});

describe("printQRCodes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uqrEncode.mockReturnValue(fakeUqr(21));
  });

  it("returns early when disabled", () => {
    const logger = { log: vi.fn(), warn: vi.fn() };
    expect(printQRCodes(3000, { enabled: false, logger })).toEqual([]);
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(uqrEncode).not.toHaveBeenCalled();
  });

  it("filters URLs, prints QR codes, and returns the final URL list", () => {
    networkInterfaces.mockReturnValue({
      en0: [
        { family: "IPv4", internal: false, address: "192.168.1.20" },
        { family: "IPv4", internal: false, address: "10.0.0.4" },
      ],
    });

    const logger = { log: vi.fn(), warn: vi.fn() };

    const urls = printQRCodes(3000, {
      filter: (url) => url.includes("192.168."),
      logger,
      path: "/demo",
    });

    expect(urls).toEqual(["http://192.168.1.20:3000/demo"]);
    expect(uqrEncode).toHaveBeenCalledTimes(1);
    expect(uqrEncode).toHaveBeenCalledWith("http://192.168.1.20:3000/demo");
    expect(logger.log).toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns when no usable LAN address exists", () => {
    networkInterfaces.mockReturnValue({
      lo0: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
      en0: [{ family: "IPv4", internal: false, address: "169.254.1.5" }],
    });

    const logger = { log: vi.fn(), warn: vi.fn() };

    expect(printQRCodes(3000, { logger })).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]?.[0])).toContain(
      "No local network IPv4 addresses found.",
    );
    expect(uqrEncode).not.toHaveBeenCalled();
  });
});
