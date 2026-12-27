import { readFile } from "node:fs/promises";
import path from "node:path";

export async function readReleaseSha() {
    const sha = await readFile(path.join(process.cwd(), ".imenu-commit-sha"), "utf8")
        .then(value => value.trim())
        .catch(() => "");
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}
