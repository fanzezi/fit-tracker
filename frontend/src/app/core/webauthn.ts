import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';

/** Options as the API sends them: binary fields (challenge, ids) are base64url strings. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PasskeyOptionsJson = Record<string, any>;

/** The browser's answer in JSON form (same shape as PublicKeyCredential.toJSON()). */
export interface PasskeyCredentialJson {
  id: string;
  rawId: string;
  type: string;
  response: Record<string, unknown>;
  clientExtensionResults: Record<string, unknown>;
}

/**
 * Thin wrapper around navigator.credentials, so components and tests don't touch the browser API.
 * Converts the API's JSON options to what the browser wants (ArrayBuffers) and the answer back.
 */
@Injectable({ providedIn: 'root' })
export class WebAuthn {
  supported(): boolean {
    return typeof window !== 'undefined' && 'PublicKeyCredential' in window && !!navigator.credentials;
  }

  async create(options: PasskeyOptionsJson): Promise<PasskeyCredentialJson> {
    const o = withoutNulls(options);
    const publicKey: PublicKeyCredentialCreationOptions = {
      ...o,
      challenge: fromBase64Url(o['challenge']),
      user: { ...o['user'], id: fromBase64Url(o['user'].id) },
      excludeCredentials: (o['excludeCredentials'] ?? []).map(descriptor),
    } as PublicKeyCredentialCreationOptions;

    const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential;
    const response = credential.response as AuthenticatorAttestationResponse;
    return {
      id: credential.id,
      rawId: toBase64Url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        attestationObject: toBase64Url(response.attestationObject),
        transports: response.getTransports?.() ?? [],
      },
      clientExtensionResults: {},
    };
  }

  async get(options: PasskeyOptionsJson): Promise<PasskeyCredentialJson> {
    const o = withoutNulls(options);
    const publicKey: PublicKeyCredentialRequestOptions = {
      ...o,
      challenge: fromBase64Url(o['challenge']),
      allowCredentials: (o['allowCredentials'] ?? []).map(descriptor),
    } as PublicKeyCredentialRequestOptions;

    const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential;
    const response = credential.response as AuthenticatorAssertionResponse;
    return {
      id: credential.id,
      rawId: toBase64Url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        authenticatorData: toBase64Url(response.authenticatorData),
        signature: toBase64Url(response.signature),
        userHandle: response.userHandle ? toBase64Url(response.userHandle) : null,
      },
      clientExtensionResults: {},
    };
  }
}

/** A message for the person, from a browser or API error during a passkey request. */
export function passkeyErrorMessage(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
        return 'The passkey request was cancelled or timed out.';
      case 'InvalidStateError':
        return 'This device already has a passkey for your account.';
      case 'SecurityError':
        return "Passkeys can't be used on this address. Open FitTrack at its usual address (for development: http://localhost:4200).";
    }
  }
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return "Can't reach the API. Is the backend running?";
    if (typeof err.error?.detail === 'string') return err.error.detail;
  }
  return 'Something went wrong with the passkey. Please try again.';
}

/** A name to recognise this passkey by later, such as "Windows · Edge". */
export function defaultPasskeyName(userAgent = navigator.userAgent): string {
  const device = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Mac OS X/.test(userAgent)
          ? 'Mac'
          : /Windows/.test(userAgent)
            ? 'Windows'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  return [device, browser].filter(Boolean).join(' · ') || 'Passkey';
}

function descriptor(d: { id: string; type: string; transports?: string[] }): PublicKeyCredentialDescriptor {
  return { ...d, id: fromBase64Url(d.id) } as PublicKeyCredentialDescriptor;
}

/** The API leaves unused fields as null; the browser wants them left out. */
function withoutNulls(value: PasskeyOptionsJson): PasskeyOptionsJson {
  return JSON.parse(JSON.stringify(value), (_, v) => (v === null ? undefined : v));
}

export function toBase64Url(buffer: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
