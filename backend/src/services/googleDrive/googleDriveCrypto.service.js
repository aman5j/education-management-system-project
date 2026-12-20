
import crypto from "crypto";

const ENCRYPTION_VERSION = 1;
const ALGORITHM = "aes-256-gcm";
const AAD = Buffer.from("ems-google-drive-secret-v1", "utf8");

const getEncryptionKey = () => {
  const configuredKey = process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY;

  if (!configuredKey) {
    throw new Error(
      "GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY is not configured."
    );
  }

  const key = Buffer.from(configuredKey, "base64");

  if (
    key.length !== 32 ||
    key.toString("base64") !== configuredKey
  ) {
    throw new Error(
      "GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY must be a valid Base64-encoded 32-byte key."
    );
  }

  return key;
};

export const encryptGoogleDriveSecret = (plainText) => {
  if (typeof plainText !== "string" || !plainText.length) {
    throw new Error("A non-empty secret is required for encryption.");
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);

  const ciphertext = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    encryptionVersion: ENCRYPTION_VERSION,
  };
};

export const decryptGoogleDriveSecret = (encrypted) => {
  if (
    !encrypted ||
    encrypted.encryptionVersion !== ENCRYPTION_VERSION ||
    typeof encrypted.ciphertext !== "string" ||
    typeof encrypted.iv !== "string" ||
    typeof encrypted.authTag !== "string"
  ) {
    throw new Error("Invalid or unsupported encrypted secret.");
  }

  const key = getEncryptionKey();
  const iv = Buffer.from(encrypted.iv, "base64");
  const ciphertext = Buffer.from(encrypted.ciphertext, "base64");
  const authTag = Buffer.from(encrypted.authTag, "base64");

  if (
    iv.length !== 12 ||
    authTag.length !== 16 ||
    !ciphertext.length
  ) {
    throw new Error("Encrypted secret data is invalid.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
};
