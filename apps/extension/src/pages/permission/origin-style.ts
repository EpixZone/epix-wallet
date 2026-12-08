import { CSSProperties } from "react";

// A requesting origin can be one long word (an EpixNet xite host such as
// epix-<address>.localhost:42222), so let it wrap at any character instead of
// running past both edges of a phone-width popup.
export const permissionOriginStyle: CSSProperties = {
  maxWidth: "100%",
  textAlign: "center",
  overflowWrap: "anywhere",
};
