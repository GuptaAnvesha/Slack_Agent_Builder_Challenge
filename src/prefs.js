import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(__dirname, "..", "data", "prefs.json");

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

function save(prefs) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(prefs, null, 2));
}

export function getLanguage(userId) {
  return load()[userId]?.language || null;
}

export function setLanguage(userId, language) {
  const prefs = load();
  prefs[userId] = { ...prefs[userId], language };
  save(prefs);
}
