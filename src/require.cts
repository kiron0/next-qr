import {
  NextQRCodePlugin,
  getLocalNetworkUrls,
  printQRCodes,
  withQRCode,
} from "./index";

const exported = Object.assign(withQRCode, {
  default: withQRCode,
  withQRCode,
  NextQRCodePlugin,
  getLocalNetworkUrls,
  printQRCodes,
});

export = exported;
