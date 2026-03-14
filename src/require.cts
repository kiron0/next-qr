import {
  NextQRCodePlugin,
  getLocalNetworkUrls,
  getPreferredNetworkUrl,
  printQRCodes,
  withQRCode,
} from './index';

const exported = Object.assign(withQRCode, {
  default: withQRCode,
  withQRCode,
  NextQRCodePlugin,
  getLocalNetworkUrls,
  getPreferredNetworkUrl,
  printQRCodes,
});

export = exported;
