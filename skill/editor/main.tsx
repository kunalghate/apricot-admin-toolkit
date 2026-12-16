import { createRoot } from "react-dom/client";
import { Editor } from "./Editor";

declare global {
  interface Window {
    __SPEC__: unknown;
  }
}
createRoot(document.getElementById("root")!).render(<Editor initial={window.__SPEC__} />);
