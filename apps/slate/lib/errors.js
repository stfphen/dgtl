/** An error the page can show as written: a code, a sentence and an HTTP status. */
export class SlateError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
