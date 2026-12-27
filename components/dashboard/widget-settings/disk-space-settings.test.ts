// Mock native storage before importing — disk-space-settings pulls in
// use-widget-settings → config-store → AsyncStorage/SecureStore at module
// load. The functions under test are pure. Same shims as the other unit tests.
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []),
    multiGet: jest.fn(async () => []),
    multiSet: jest.fn(async () => {}),
    multiRemove: jest.fn(async () => {}),
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

import { resolveDiskSpaceSource } from "./disk-space-settings";

describe("resolveDiskSpaceSource", () => {
  it("keeps the stored source when that kind is available", () => {
    expect(
      resolveDiskSpaceSource("sonarr", { radarr: true, sonarr: true, lidarr: false, scryer: false }),
    ).toBe("sonarr");
  });

  it("falls back to the first configured kind in radarr → sonarr → lidarr order", () => {
    expect(
      resolveDiskSpaceSource("radarr", { radarr: false, sonarr: true, lidarr: true, scryer: false }),
    ).toBe("sonarr");
    expect(
      resolveDiskSpaceSource("sonarr", { radarr: false, sonarr: false, lidarr: true, scryer: false }),
    ).toBe("lidarr");
  });

  it("falls back to scryer when it is the only configured kind", () => {
    expect(
      resolveDiskSpaceSource("radarr", { radarr: false, sonarr: false, lidarr: false, scryer: true }),
    ).toBe("scryer");
  });

  it("returns the stored source when nothing is configured", () => {
    expect(
      resolveDiskSpaceSource("lidarr", { radarr: false, sonarr: false, lidarr: false, scryer: false }),
    ).toBe("lidarr");
  });
});
