import { spawn } from "node:child_process";

/** Fixed executables + argument arrays. Never interpolate a URL into a shell command. */
export function browserCommand(platform, address) {
  const url = new URL(address);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.username ||
    url.password
  )
    throw new Error(
      "Автоматическое открытие разрешено только для локального адреса игры.",
    );
  if (platform === "win32")
    return ["rundll32.exe", ["url.dll,FileProtocolHandler", url.href]];
  if (platform === "darwin") return ["open", [url.href]];
  if (platform === "linux") return ["xdg-open", [url.href]];
  throw new Error("На этой системе откройте адрес игры вручную.");
}

export function openBrowser(
  address,
  { platform = process.platform, spawnProcess = spawn } = {},
) {
  return new Promise((resolve, reject) => {
    try {
      const [command, args] = browserCommand(platform, address);
      const child = spawnProcess(command, args, {
        shell: false,
        windowsHide: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0
          ? resolve()
          : reject(new Error("Не удалось запустить браузер.")),
      );
    } catch (error) {
      reject(error);
    }
  });
}
