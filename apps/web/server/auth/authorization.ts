export class AuthorizationError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export function assertOwnsUserId(authenticatedUserId: string, resourceUserId: string): void {
  if (authenticatedUserId !== resourceUserId) {
    throw new AuthorizationError();
  }
}
