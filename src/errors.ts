/**
 * An error that the owners can act on, such as a bad seed file or a bad PORT.
 * The launcher prints only its message, with no stack trace.
 */
export class UserError extends Error {
  readonly userFacing = true;
}
