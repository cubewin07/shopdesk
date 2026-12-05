-- Encrypted secrets (ciphertext only; see SafeStorageSecretStore)
CREATE TABLE secrets (
  key   TEXT PRIMARY KEY,
  value BLOB NOT NULL
);
