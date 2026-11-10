// Agency A1b: every server-function call carries the browser's current account. The server treats it as a request
// only: resolveScope re-checks the caller's role on that client account before anything is read or written.
import { createMiddleware } from "@tanstack/react-start";
import { ACCOUNT_HEADER, encodeAccountHeader, readCurrentAccount } from "./account-current";

export const attachRoverAccount = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const v = encodeAccountHeader(readCurrentAccount());
  return next({ headers: v ? { [ACCOUNT_HEADER]: v } : {} });
});
