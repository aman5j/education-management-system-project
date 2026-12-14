import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;
export const CURRENT_ENCRYPTION_KEY_VERSION = 1;

export class TokenCryptoError extends Error {
  constructor(
    message,
    { statusCode = 500, code = "GOOGLE_TOKEN_CRYPTO_ERROR" } = {}
  ) {
    super(message);
    this.name = "TokenCryptoError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const resolveTokenEncryptionKey = () => {
  const raw = String(
    process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY || ""
  ).trim();

  if (!raw) {
    throw new TokenCryptoError(
      "GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY is not configured.",
      {
        statusCode: 500,
        code: "GOOGLE_TOKEN_ENCRYPTION_KEY_MISSING",
      }
    );
  }

  let keyBuffer = null;

  if (/^[a-f0-9]{64}$/i.test(raw)) {
    keyBuffer = Buffer.from(raw, "hex");
  } else {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === KEY_LENGTH_BYTES) {
      keyBuffer = decoded;
    }
  }

  if (!keyBuffer || keyBuffer.length !== KEY_LENGTH_BYTES) {
    throw new TokenCryptoError(
      "GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY must be a 32-byte key (64 hex characters or 32-byte base64).",
      {
        statusCode: 500,
        code: "GOOGLE_TOKEN_ENCRYPTION_KEY_INVALID",
      }
    );
  }

  return keyBuffer;
};

export const encryptToken = (plaintext, { instituteId } = {}) => {
  if (typeof plaintext !== "string" || !plaintext.trim()) {
    throw new TokenCryptoError("A non-empty token string is required.", {
      statusCode: 400,
      code: "INVALID_TOKEN_PLAINTEXT",
    });
  }

  if (!instituteId) {
    throw new TokenCryptoError("instituteId context is required for token encryption.", {
      statusCode: 400,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  const key = resolveTokenEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(String(instituteId), "utf8"));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedRefreshToken: encrypted.toString("base64"),
    tokenIv: iv.toString("base64"),
    tokenAuthTag: authTag.toString("base64"),
    encryptionKeyVersion: CURRENT_ENCRYPTION_KEY_VERSION,
  };
};

export const decryptToken = (
  {
    encryptedRefreshToken,
    tokenIv,
    tokenAuthTag,
    encryptionKeyVersion = CURRENT_ENCRYPTION_KEY_VERSION,
  } = {},
  { instituteId } = {}
) => {
  if (!encryptedRefreshToken || !tokenIv || !tokenAuthTag) {
    throw new TokenCryptoError("Encrypted token payload is incomplete.", {
      statusCode: 500,
      code: "GOOGLE_TOKEN_PAYLOAD_INCOMPLETE",
    });
  }

  if (!instituteId) {
    throw new TokenCryptoError("instituteId context is required for token decryption.", {
      statusCode: 400,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  if (Number(encryptionKeyVersion) !== CURRENT_ENCRYPTION_KEY_VERSION) {
    throw new TokenCryptoError(
      `Unsupported token encryption key version: ${encryptionKeyVersion}.`,
      {
        statusCode: 500,
        code: "UNSUPPORTED_ENCRYPTION_KEY_VERSION",
      }
    );
  }

  const key = resolveTokenEncryptionKey();

  try {
    const iv = Buffer.from(tokenIv, "base64");
    const authTag = Buffer.from(tokenAuthTag, "base64");
    const ciphertext = Buffer.from(encryptedRefreshToken, "base64");

    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== 16) {
      throw new Error("Invalid IV or authentication tag length.");
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAAD(Buffer.from(String(instituteId), "utf8"));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);

    return decrypted.toString("utf8");
  } catch (error) {
    if (error instanceof TokenCryptoError) {
      throw error;
    }

    throw new TokenCryptoError(
      "Unable to decrypt stored Google OAuth refresh token.",
      {
        statusCode: 500,
        code: "GOOGLE_TOKEN_DECRYPT_FAILED",
      }
    );
  }
};
