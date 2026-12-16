/** Error types only, no imports: safe for apiHelpers to import from anywhere. */
export class SwiggyAuthError extends Error {
  constructor(message = "Sign in to Swiggy again.") {
    super(message);
  }
}

export class SwiggyToolError extends Error {}
