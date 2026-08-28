export function promptWebFilePicker(
  accept?: string,
  multiple = false,
): Promise<File[]> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve([]);
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    if (accept) {
      input.accept = accept;
    }
    input.multiple = multiple;
    input.style.position = "fixed";
    input.style.top = "-9999px";
    input.style.left = "-9999px";
    input.style.opacity = "0";
    document.body.appendChild(input);

    let resolved = false;
    const cleanup = () => {
      if (input.parentNode) {
        input.remove();
      }
    };

    input.addEventListener("change", () => {
      if (!resolved) {
        resolved = true;
        const files = Array.from(input.files ?? []);
        cleanup();
        resolve(files);
      }
    });

    const onFocus = () => {
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          const files = Array.from(input.files ?? []);
          cleanup();
          resolve(files);
        }
      }, 500);
    };
    window.addEventListener("focus", onFocus, { once: true });

    input.click();
  });
}
