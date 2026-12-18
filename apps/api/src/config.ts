export type ApiConfig = {
  jwtSecret: string;
  deviceEnrollSecret: string;
  allowPublicRegistration: boolean;
  callRecordingDefault: boolean;
  allowLegacyPasswordMigration: boolean;
};

export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigValidationError';
  }
}

const KNOWN_UNSAFE_SECRET_VALUES = new Set([
  'change-me-local-jwt-secret-min-32-chars',
  'change-me-device-enroll-secret',
  'change-me-on-enroll',
  'changeme',
  'secret',
  'password'
]);

const MIN_JWT_SECRET_LENGTH = 32;
const MIN_DEVICE_ENROLL_SECRET_LENGTH = 16;

function isMissingOrEmpty(value: string | undefined): boolean {
  return value === undefined || value.trim().length === 0;
}

function isKnownUnsafeSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (KNOWN_UNSAFE_SECRET_VALUES.has(normalized)) return true;
  if (normalized.includes('change-me')) return true;
  if (normalized.includes('replace-me')) return true;
  if (normalized.includes('example')) return true;
  return false;
}

function validateSecret(name: string, value: string | undefined, minLength: number, purpose: string): string {
  if (value === undefined) {
    throw new ConfigValidationError(
      `${name} ist nicht gesetzt. ${purpose} muss explizit als Umgebungsvariable konfiguriert werden (kein Default/Fallback).`
    );
  }
  if (value.trim().length === 0) {
    throw new ConfigValidationError(
      `${name} ist leer. ${purpose} muss explizit konfiguriert werden und darf nicht leer sein.`
    );
  }
  if (isKnownUnsafeSecret(value)) {
    throw new ConfigValidationError(
      `${name} verwendet einen bekannten unsicheren Beispiel-/Platzhalterwert. Bitte einen eigenen, nicht ableitbaren Secret-Wert konfigurieren (keinen Beispielwert aus Doku/.env-Beispielen).`
    );
  }
  if (value.length < minLength) {
    throw new ConfigValidationError(
      `${name} ist zu kurz (mindestens ${minLength} Zeichen erforderlich). Die Mindestlänge ist nur eine Mindestanforderung und kein Entropienachweis; der Wert muss zusätzlich zufällig/unkonfigurierbar erraten sein.`
    );
  }
  return value;
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const jwtSecret = validateSecret(
    'MAAS_JWT_SECRET',
    env.MAAS_JWT_SECRET,
    MIN_JWT_SECRET_LENGTH,
    'Das JWT-Signatur-Secret'
  );
  const deviceEnrollSecret = validateSecret(
    'MAAS_DEVICE_ENROLL_SECRET',
    env.MAAS_DEVICE_ENROLL_SECRET,
    MIN_DEVICE_ENROLL_SECRET_LENGTH,
    'Das Device-Enrollment-Secret'
  );

  return {
    jwtSecret,
    deviceEnrollSecret,
    allowPublicRegistration: (env.MAAS_ALLOW_PUBLIC_REGISTRATION || 'false').toLowerCase() === 'true',
    callRecordingDefault: (env.MAAS_CALL_RECORDING_DEFAULT || 'false').toLowerCase() === 'true',
    // Temporary migration switch for legacy SHA-256 password hashes (P0-SEC-002).
    // Default false (fail-closed). Enable explicitly during migration window, then disable.
    allowLegacyPasswordMigration: (env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION || 'false').toLowerCase() === 'true'
  };
}
