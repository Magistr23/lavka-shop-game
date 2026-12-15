import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
test(
  "Windows bootstrap rejects unsafe paths, bad hashes, interrupted downloads and corrupt executables",
  { skip: process.platform !== "win32" },
  () => {
    const output = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        fileURLToPath(new URL("./bootstrap.test.ps1", import.meta.url)),
      ],
      { encoding: "utf8", timeout: 30000, windowsHide: true },
    );
    assert.equal(output.split("PASS:").length - 1, 6, output);
  },
);
