import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

export async function openEditor(t, handleEngine, outDir = "dist") {
  const server = await preview({ build: { outDir }, preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  if (handleEngine) {
    await page.route("http://127.0.0.1:50021/**", route => handleEngine(route, new URL(route.request().url())));
  }
  await page.goto(server.resolvedUrls.local[0]);
  return page;
}

export function silentWav(seconds) {
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * 2 * seconds);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

export function respondToTalk(route, pathname, wav) {
  if (pathname === "/speakers") return route.fulfill({ json: [
    { name: "甲", styles: [{ id: 0, name: "通常" }] },
    { name: "乙", styles: [{ id: 7, name: "元気" }] },
  ] });
  if (pathname === "/audio_query") return route.fulfill({ json: {
    accent_phrases: [], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
    prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 8000, outputStereo: false,
  } });
  if (pathname === "/synthesis") return route.fulfill({ contentType: "audio/wav", body: wav });
  return route.abort();
}
