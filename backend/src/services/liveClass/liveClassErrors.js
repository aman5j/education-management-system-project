export class LiveClassPolicyError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "LIVE_CLASS_POLICY_ERROR" } = {}
  ) {
    super(message);
    this.name = "LiveClassPolicyError";
    this.statusCode = statusCode;
    this.code = code;
  }
}
